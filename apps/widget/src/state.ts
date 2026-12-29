/*
 * The Store: everything this client knows about the room, folded into one view by the pure
 * engine (@polly/sim foldRoom). It never decides a rule itself; it collects events, keeps own
 * guesses pending until the room echoes them, catches up via hello/digest, writes the own ledger
 * and reports medals (GAME.md §6).
 *
 * Saved in localStorage:
 *   polly.room.<user>|<room>    digest-shaped cache of known guesses/passes + the last config
 *   polly.ledger.<user>|<room>  signature of the last ledger written (no repeated writes)
 *   polly.medals.<user>|<room>  medals already shown (pop-ups only for new ones)
 *   polly.cheered.<user>|<room> last day whose solve/miss was celebrated on this device
 *   polly.practised.<user>|<room> the last practice words (a new round skips them)
 *
 * No DOM access here (only timers and storage), so the store runs in unit tests.
 */
import {
  buildDigest, buildLedger, canReceive, checkGuess, configForDay, crackersFor, digestDay, digestEvents, earnedMedals, foldRoom,
  isAccepted, isEvening, makeConfig, mergeEvents, needsSync, startsToday, normalizeWord, parseConfig, parseDigest, parseHello, parseLedger,
  parsePerch, passesLeft, poolLeft, progressFor, responderDelay, todayKey, LEDGER_RECENT, PRACTICE_MEMORY,
  type ConfigEntry, type CountedGuess, type DayBoard, type DigestContent, type KnownEvent, type Lang, type Ledger, type MedalId,
  type RejectReason, type RoomEvent as SimEvent, type RoomView,
} from "@polly/sim";
import { canSendState, creatorsOf, type PowerLevels } from "./net/power";
import { CREATE, EV, MEMBER, POWER } from "./net/caps";
import type { Clock } from "./net/clock";
import { MarcadeReporter } from "./net/marcade";
import type { KV, Room, RoomEvent } from "./net/room";

/** A day's end (solve, miss) counts once nothing changed for this long and nothing of ours is pending. */
export const SETTLE_MS = 4000;
export const HELLO_EVERY_MS = 20_000;
export const DIGEST_EVERY_MS = 10_000;
export const PERCH_SHOW_MS = 20_000;
/** Re-asking for a digest while history is still missing: 20 s, 40 s, 80 s ... up to 10 min, at most HELLO_MAX_TRIES per session. */
export const HELLO_MAX_MS = 10 * 60_000;
export const HELLO_MAX_TRIES = 8;
export const PERCH_EVERY_MS = 30_000;
export const LEDGER_EVERY_MS = 30_000;
/** Matrix events must stay well under 64 KiB. */
export const DIGEST_MAX_BYTES = 40_000;
const ACTIVE_MS = 30 * 60_000;
const JOIN_GRACE_MS = 8000;

export interface Pending {
  tmp: string;
  word: string;
  day: string;
  at: number;
  eventId?: string;
}

export type StoreEvent =
  | { k: "load" }
  | { k: "view" }
  | { k: "squawk"; guesses: CountedGuess[] }
  | { k: "rejected"; reason: RejectReason; word: string }
  | { k: "sendFailed"; what: "guess" | "pass" | "config" }
  | { k: "passIn"; from: string }
  | { k: "perch" }
  | { k: "medal"; ids: MedalId[] }
  | { k: "names" }
  | { k: "power" };

export type FeedResult = { ok: true } | { ok: false; reason: "unknown" | "length" | "no-crackers" | "closed" | "repeat" | "busy" };

const memoryKV = (): KV => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};
const defaultKV = (): KV => {
  try { if (typeof localStorage !== "undefined") return localStorage; } catch { /* sandboxed */ }
  return memoryKV();
};

export interface StoreOptions {
  kv?: KV;
  /** 0..1, for the responder jitter (tests pass a fixed value). */
  random?: () => number;
  /** Real local time in ms (rate limits, perch display). */
  realNow?: () => number;
  lang?: () => Lang;
}

const isMxidLike = (s: string) => /^@[^:]+:.+/.test(s);
const localpart = (uid: string) => uid.replace(/^@/, "").split(":")[0]!;

export class Store {
  /** Guesses and passes known by event id (room copies win over digest copies). */
  readonly known = new Map<string, KnownEvent>();
  config: ConfigEntry[] = [];
  private configTs = -1;
  configSender = "";
  readonly ledgers = new Map<string, Ledger>();
  power: PowerLevels | null = null;
  /** Room version 12+ creators (m.room.create sender + additional_creators): top power, not in power_levels. */
  creators = new Set<string>();
  readonly members = new Set<string>();
  /** Newest origin_server_ts applied per state "type|state_key": hosts deliver state history in any order. */
  private stateTs = new Map<string, number>();
  /** sender -> real local time their perch claim arrived */
  readonly perches = new Map<string, number>();
  pending: Pending[] = [];
  view: RoomView;
  loaded = false;
  /** False when the chat app never answered the widget handshake (nothing reaches the room). */
  connected = true;
  readonly reporter: MarcadeReporter;

  private subs = new Set<(e: StoreEvent) => void>();
  private kv: KV;
  private random: () => number;
  private real: () => number;
  private uiLang: () => Lang;
  private readonly scope: string;
  private seq = 0;
  private active = new Map<string, number>();
  private readyAt = 0;
  private lastChangeAt = 0;
  private lastHelloAt = -Infinity;
  private helloTries = 0;
  private helloWait = HELLO_EVERY_MS;
  private lastDigestAt = -Infinity;
  private lastPerchAt = -Infinity;
  private lastLedgerAt = -Infinity;
  private digestTimer: ReturnType<typeof setTimeout> | null = null;
  private ledgerTimer: ReturnType<typeof setTimeout> | null = null;
  private cacheTimer: ReturnType<typeof setTimeout> | null = null;
  private stateBlocked = false;
  private myCounted = new Set<string>();
  private todayIds = new Set<string>();
  private medalsSeen: Set<string>;
  private passSending = false;

  constructor(public room: Room, public clock: Clock, opts: StoreOptions = {}) {
    this.kv = opts.kv ?? defaultKV();
    this.random = opts.random ?? Math.random;
    this.real = opts.realNow ?? (() => Date.now());
    this.uiLang = opts.lang ?? (() => "en");
    this.scope = `${room.me}|${room.roomId}`;
    this.reporter = new MarcadeReporter(room);
    this.medalsSeen = new Set(this.loadJSON<string[]>(`polly.medals.${this.scope}`, []));
    this.view = this.fold();
  }

  on(f: (e: StoreEvent) => void) { this.subs.add(f); return () => this.subs.delete(f); }
  private emit(e: StoreEvent) { this.subs.forEach((f) => f(e)); }

  private loadJSON<T>(k: string, d: T): T {
    try { const v = this.kv.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; }
  }
  private saveJSON(k: string, v: unknown) { try { this.kv.setItem(k, JSON.stringify(v)); } catch { /* full or blocked */ } }

  get me() { return this.room.me; }
  get today() { return this.view.today; }
  get board(): DayBoard { return this.view.todayBoard; }
  now() { return this.clock.now(); }

  name(uid: string): string {
    const n = this.room.names.get(uid);
    if (n && !isMxidLike(n)) return n;
    if (uid === this.me && this.room.myName && !isMxidLike(this.room.myName)) return this.room.myName;
    const ln = this.ledgers.get(uid)?.name;
    if (ln && !isMxidLike(ln)) return ln;
    return localpart(uid);
  }

  // ------------------------------------------------------------ load

  async load() {
    // listen first: the room buffers what arrived before (Element's one update_state push)
    this.room.onEvent((e) => this.ingest(e, !this.loaded));
    const cache = this.loadJSON<{ d?: unknown; cfg?: [unknown, number, string] } | null>(`polly.room.${this.scope}`, null);
    const cd = parseDigest(cache?.d);
    if (cd) mergeEvents(this.known, digestEvents(cd.days), "digest");
    if (cache?.cfg) this.takeConfig(cache.cfg[0], cache.cfg[1], cache.cfg[2] ?? "");
    const ok = await this.room.ready;
    if (ok) {
      const safe = (p: Promise<RoomEvent[]>) => p.catch(() => [] as RoomEvent[]);
      const all = await Promise.all([
        safe(this.room.readState(EV.config, "")),
        safe(this.room.readState(EV.ledger)),
        safe(this.room.readState(POWER, "")),
        safe(this.room.readState(CREATE, "")),
        safe(this.room.readState(MEMBER)),
        safe(this.room.readTimeline(EV.guess, 200)),
        safe(this.room.readTimeline(EV.pass, 60)),
        safe(this.room.readTimeline(EV.digest, 5)),
        safe(this.room.readTimeline(EV.ledger, 40)),
      ]);
      for (const list of all) for (const e of list) this.ingest(e, true);
    }
    this.loaded = true;
    this.connected = ok;
    this.readyAt = this.real();
    this.recompute(true);
    this.emit({ k: "load" });
    this.emit({ k: "view" });
    this.checkMedals(true);
    if (ok && this.syncNeeded()) this.hello();
    this.ledgerSoon(5000);
  }

  /** Is anything missing that only the other players can tell us? */
  syncNeeded(): boolean {
    const v = this.view;
    const eventDays = new Set<string>();
    for (const [d, b] of v.boards) if (b.counted.length) eventDays.add(d);
    const claimedPlayed = new Set<string>();
    for (const l of this.ledgers.values()) {
      if (l.sender === this.me) continue;
      for (const [d, x] of l.days) if (x.solved || x.n > 0) claimedPlayed.add(d);
    }
    const others = new Set([...v.players, ...this.active.keys()]);
    others.delete(this.me);
    return needsSync({ today: v.today, eventDays, claimedPlayed, otherPlayers: others.size });
  }

  // ------------------------------------------------------------ ingest

  /**
   * State events: apply only the newest per (type, state_key). Hosts return several events per key
   * (next.marcade.app: history newest first, so an old invite would undo the join and old power levels
   * would win), and live pushes can interleave with reads. A tie (same ts) takes the later one.
   */
  private isStale(e: RoomEvent): boolean {
    if (e.state_key === undefined) return false;
    const k = `${e.type}|${e.state_key}`;
    const prev = this.stateTs.get(k);
    if (prev !== undefined && e.ts < prev) return true;
    this.stateTs.set(k, e.ts);
    return false;
  }

  ingest(e: RoomEvent, quiet: boolean) {
    if (e.state_key !== undefined && (e.type === MEMBER || e.type === POWER || e.type === CREATE || e.type === EV.config || e.type === EV.ledger) && this.isStale(e)) return;
    if (e.sender && e.sender !== this.me && e.type.startsWith("io.pollys_secret_word.")) this.active.set(e.sender, this.real());
    switch (e.type) {
      case EV.guess:
      case EV.pass: {
        if (!e.event_id) return;
        const kind = e.type === EV.guess ? "guess" : "pass";
        const ev: SimEvent = { id: e.event_id, sender: e.sender, ts: e.ts, type: kind, content: e.content };
        if (kind === "guess" && e.sender === this.me) this.resolvePending(e.event_id, e.content);
        if (mergeEvents(this.known, [ev], "room") && !quiet) this.changed();
        else if (!quiet && kind === "guess" && e.sender === this.me) this.changed();
        return;
      }
      case EV.config:
        if ((e.state_key ?? "") !== "") return;
        if (this.takeConfig(e.content, e.ts, e.sender) && !quiet) { this.saveCacheSoon(); this.changed(); }
        return;
      case EV.ledger: {
        if (e.state_key !== undefined && e.state_key !== e.sender) return;
        const l = parseLedger(e.content, e.sender);
        if (!l) return;
        const cur = this.ledgers.get(e.sender);
        if (cur && cur.ts >= l.ts) return;
        this.ledgers.set(e.sender, l);
        if (!quiet) this.changed();
        return;
      }
      case EV.perch: {
        const p = parsePerch(e.content);
        if (!p || e.sender === this.me || quiet || p.day !== this.today) return;
        this.perches.set(e.sender, this.real());
        this.emit({ k: "perch" });
        return;
      }
      case EV.hello:
        if (!quiet && this.loaded && e.sender !== this.me && parseHello(e.content)) this.scheduleDigest(e.event_id, e.sender);
        return;
      case EV.digest: {
        if (!quiet && e.sender === this.me) this.lastDigestAt = this.real();
        else if (!quiet && this.digestTimer) { clearTimeout(this.digestTimer); this.digestTimer = null; } // somebody answered
        const d = parseDigest(e.content);
        if (d && mergeEvents(this.known, digestEvents(d.days), "digest") && !quiet) this.changed();
        return;
      }
      case POWER:
        if ((e.state_key ?? "") !== "") return;
        this.power = e.content;
        if (!quiet) this.emit({ k: "power" });
        return;
      case CREATE:
        if ((e.state_key ?? "") !== "") return;
        this.creators = creatorsOf(e);
        if (!quiet) this.emit({ k: "power" });
        return;
      case MEMBER: {
        const uid = e.state_key;
        if (!uid) return;
        const join = e.content.membership === "join";
        const isNew = join && !this.members.has(uid);
        if (join) this.members.add(uid); else this.members.delete(uid);
        if (!quiet) this.emit({ k: "names" });
        // a new member joined while we play: tell them what is going on (one peer answers)
        if (isNew && !quiet && uid !== this.me && this.loaded && this.real() - this.readyAt > JOIN_GRACE_MS) this.scheduleDigest(undefined, uid);
        return;
      }
    }
  }

  private takeConfig(content: unknown, ts: number, sender: string): boolean {
    if (!Number.isFinite(ts) || ts < this.configTs) return false;
    const entries = parseConfig(content, ts);
    if (!entries.length) return false;
    this.config = entries;
    this.configTs = ts;
    this.configSender = sender;
    this.configRaw = [content, ts, sender];
    return true;
  }
  private configRaw: [unknown, number, string] | null = null;

  private boardSig(): string {
    const b = this.view.todayBoard;
    return `${b.day}|${b.lang}|${b.state}|${b.counted.map((g) => g.id).join(",")}|${b.passes.map((p) => p.id).join(",")}|${b.rejected.map((r) => r.ev.id).join(",")}`;
  }

  /** Re-folds after new room data. Only a change to today's board restarts the settle wait (ledgers and old days do not). */
  private changed() {
    const before = this.boardSig();
    this.recompute(false);
    if (this.boardSig() !== before) this.lastChangeAt = this.real();
    this.saveCacheSoon();
    this.ledgerSoon();
  }

  // ------------------------------------------------------------ the view

  private fold(): RoomView {
    return foldRoom({ roomId: this.room.roomId, config: this.config, events: [...this.known.values()], ledgers: [...this.ledgers.values()], now: this.clock.now() });
  }

  /** Re-fold everything; emits squawks for new counted guesses and kind words for rejected own ones. */
  recompute(quiet = false) {
    const prevToday = this.view.today;
    this.view = this.fold();
    const b = this.view.todayBoard;
    const fresh = prevToday === b.day ? b.counted.filter((g) => !this.todayIds.has(g.id)) : [];
    this.todayIds = new Set(b.counted.map((g) => g.id));
    // own guesses that lost a race: ones we were waiting for, or ones that counted before
    const nowCounted = new Set(b.counted.filter((g) => g.sender === this.me).map((g) => g.id));
    if (!quiet && prevToday === b.day) {
      for (const r of b.rejected) {
        if (r.ev.sender !== this.me || r.ev.type !== "guess") continue;
        if (this.myCounted.has(r.ev.id) || this.justResolved.has(r.ev.id)) {
          const w = (r.ev.content as { word?: unknown }).word;
          this.emit({ k: "rejected", reason: r.reason, word: typeof w === "string" ? w : "" });
        }
      }
      for (const p of b.passes) if (p.to === this.me && !this.passesSeen.has(p.id)) this.emit({ k: "passIn", from: p.sender });
    }
    this.passesSeen = new Set(b.passes.map((p) => p.id));
    this.justResolved.clear();
    this.myCounted = nowCounted;
    if (!quiet && fresh.length) this.emit({ k: "squawk", guesses: fresh });
    this.emit({ k: "view" });
    if (this.loaded && !quiet) this.checkMedals(false);
  }
  private justResolved = new Set<string>();
  private passesSeen = new Set<string>();

  /** Call about once a second: re-folds when the day rolls over, drops old perch claims. */
  tick() {
    const t = todayKey(this.config, this.clock.now());
    let dirty = false;
    if (t !== this.view.today) { this.recompute(false); this.ledgerSoon(); dirty = true; }
    for (const [u, at] of this.perches) if (this.real() - at > PERCH_SHOW_MS) { this.perches.delete(u); dirty = true; }
    for (const p of this.pending) if (p.day !== t) { this.pending = this.pending.filter((x) => x !== p); dirty = true; }
    if (dirty) this.emit({ k: "view" });
    this.reaskHello();
  }

  /** Nothing pending of ours and nothing new for SETTLE_MS: a solve or miss now counts. */
  settled(): boolean {
    return this.pending.length === 0 && this.real() - this.lastChangeAt >= SETTLE_MS;
  }

  // ------------------------------------------------------------ what the UI asks

  /**
   * I am the only member of the room I can see (solo rule, GAME.md §3.2): my guesses carry
   * `alone`, which lifts the cap while nobody else has fed today. Unknown membership is not alone.
   */
  alone(): boolean {
    if (this.members.size === 0 || ![...this.members].every((u) => u === this.me)) return false;
    // somebody else is clearly around (fed today, or sent game events lately): not alone, whatever the member list says
    if (this.view.todayBoard.counted.some((g) => g.sender !== this.me)) return false;
    for (const [u, t] of this.active) if (u !== this.me && this.real() - t < ACTIVE_MS) return false;
    return true;
  }

  /** Crackers I can feed right now (own pending ones already taken off). */
  myCrackers(): number {
    const b = this.board;
    const left = crackersFor(b, this.me, this.now(), this.alone());
    const pend = this.pending.filter((p) => p.day === b.day).length;
    return Math.max(0, Math.min(left - pend, poolLeft(b) - pend));
  }
  poolLeft(): number {
    const pend = this.pending.filter((p) => p.day === this.board.day).length;
    return Math.max(0, poolLeft(this.board) - pend);
  }
  /** Passes I can give now: each needs a spare cracker (own pending guesses use them up). */
  passesLeft(): number {
    return Math.max(0, Math.min(passesLeft(this.board, this.me, this.now()), this.myCrackers()));
  }
  evening(): boolean { return isEvening(this.now(), this.board.tz); }
  /** The room language of today (word list + keyboard). */
  lang(): Lang { return this.board.lang; }
  /** The room's settings from the next day on, if a change is waiting. */
  upcomingConfig(): ConfigEntry | null {
    const last = this.config[this.config.length - 1];
    return last && last.since > this.today ? last : null;
  }
  currentConfig(): ConfigEntry { return configForDay(this.config, this.today); }

  /** Crewmates who can get a pass now (members of the room, not me). */
  passTargets(): string[] {
    const b = this.board;
    const pool = new Set<string>(this.members.size ? this.members : this.view.players);
    pool.delete(this.me);
    return [...pool].filter((u) => canReceive(b, u)).sort((a, c) => this.name(a).localeCompare(this.name(c)));
  }

  /** Who claimed the perch in the last 20 s (not me). */
  perchers(): string[] { return [...this.perches.keys()]; }

  checkWord(raw: string): FeedResult {
    const b = this.board;
    const w = normalizeWord(b.lang, raw);
    if (!w) return { ok: false, reason: "length" };
    if (this.myCrackers() <= 0) return { ok: false, reason: poolLeft(b) ? "no-crackers" : "closed" };
    if (this.pending.some((p) => p.word === w)) return { ok: false, reason: "repeat" };
    const c = checkGuess(b, this.me, w, this.now(), (x) => isAccepted(b.lang, x), this.alone());
    return c.ok ? { ok: true } : c;
  }

  // ------------------------------------------------------------ actions

  /** Feed Polly a cracker: optimistic pending entry until the room echoes it. */
  async feed(raw: string): Promise<FeedResult> {
    if (!this.loaded) return { ok: false, reason: "busy" };
    const c = this.checkWord(raw);
    if (!c.ok) return c;
    const b = this.board;
    const word = normalizeWord(b.lang, raw)!;
    const p: Pending = { tmp: `~pending-${++this.seq}`, word, day: b.day, at: this.real() };
    this.pending.push(p);
    this.emit({ k: "view" });
    try {
      const r = await this.room.send(EV.guess, { v: 1, day: b.day, word, ...(this.alone() ? { alone: true } : {}) });
      if (this.pending.includes(p)) {
        if (r.event_id && this.known.has(r.event_id)) this.dropPending(p, r.event_id);
        else p.eventId = r.event_id;
      }
    } catch {
      this.pending = this.pending.filter((x) => x !== p);
      this.emit({ k: "sendFailed", what: "guess" });
      this.emit({ k: "view" });
    }
    return { ok: true };
  }

  private resolvePending(eventId: string, content: Record<string, unknown>) {
    const p = this.pending.find((x) => x.eventId === eventId) ?? this.pending.find((x) => !x.eventId && x.word === content.word && x.day === content.day);
    if (p) this.dropPending(p, eventId);
  }
  private dropPending(p: Pending, eventId: string) {
    this.pending = this.pending.filter((x) => x !== p);
    this.justResolved.add(eventId);
  }

  async pass(to: string): Promise<boolean> {
    if (this.passSending || this.passesLeft() <= 0 || !this.passTargets().includes(to)) return false;
    this.passSending = true;
    try {
      await this.room.send(EV.pass, { v: 1, day: this.board.day, to });
      return true;
    } catch {
      this.emit({ k: "sendFailed", what: "pass" });
      return false;
    } finally { this.passSending = false; }
  }

  /** Soft "I am typing a guess" claim; only when crackers are getting scarce, at most every 30 s. */
  perch() {
    if (this.real() - this.lastPerchAt < PERCH_EVERY_MS || this.myCrackers() <= 0) return;
    if (this.poolLeft() > 3) return;
    this.lastPerchAt = this.real();
    void this.room.send(EV.perch, { v: 1, day: this.board.day }).catch(() => undefined);
  }

  /** May I change the room's language / time zone? null = unknown (try). */
  canConfigure(): boolean | null {
    return canSendState(this.power, this.me, EV.config, this.creators);
  }

  /**
   * The room has never been set up and nobody has fed Polly today: a first setting may start
   * right away (GAME.md §3.1), so a German family does not play its first day in English.
   */
  canSetUpToday(tz = localZone()): boolean {
    const b = this.board;
    return this.loaded && this.config.length === 0 && b.counted.length === 0 && this.pending.length === 0 && startsToday(tz, this.now());
  }
  /** The room still runs on the built-in default (English, UTC). */
  unconfigured(): boolean { return this.config.length === 0; }

  async setConfig(lang: Lang, tz: string, today = false): Promise<boolean> {
    const content = makeConfig(this.config, lang, tz, this.now(), today && this.canSetUpToday(tz));
    try {
      await this.room.sendState(EV.config, "", content);
      return true;
    } catch {
      this.emit({ k: "sendFailed", what: "config" });
      return false;
    }
  }

  // ------------------------------------------------------------ hello / digest

  /** Ask the room for a digest (rate limited). */
  hello() {
    if (this.room.mode !== "matrix" || this.real() - this.lastHelloAt < HELLO_EVERY_MS) return;
    this.lastHelloAt = this.real();
    this.helloTries++;
    void this.room.send(EV.hello, { v: 1 }).catch(() => undefined);
  }

  /**
   * The first hello can go unanswered (an E2EE newcomer whose keys arrive late, peers whose clients
   * cannot decrypt it yet, nobody online). While history is still missing and somebody else is in
   * the room (or wrote a ledger), ask again with a doubling wait; stop once a digest filled the gap.
   */
  private reaskHello() {
    if (!this.loaded || !this.connected || this.room.mode !== "matrix" || this.helloTries === 0) return;
    if (!this.syncNeeded()) { this.helloWait = HELLO_EVERY_MS; return; }
    if (this.helloTries >= HELLO_MAX_TRIES) return;
    const others = [...this.members].some((u) => u !== this.me) || [...this.ledgers.keys()].some((u) => u !== this.me);
    if (!others || this.real() - this.lastHelloAt < this.helloWait) return;
    this.helloWait = Math.min(this.helloWait * 2, HELLO_MAX_MS);
    this.hello();
  }

  /** The digest to send: recent days from known events, shrunk until it fits one event. */
  digest(re?: string): DigestContent {
    const boards = [...this.view.boards.values()];
    let days = 30;
    let d = buildDigest(boards, re, days);
    while (days > 1 && JSON.stringify(d).length > DIGEST_MAX_BYTES) d = buildDigest(boards, re, (days = Math.floor(days / 2)));
    return d;
  }

  /** Answer a hello / a new member, unless a better-placed peer does it first. */
  private scheduleDigest(re: string | undefined, asker: string) {
    if (this.room.mode !== "matrix" || this.digestTimer) return;
    if (this.real() - this.lastDigestAt < DIGEST_EVERY_MS) return;
    if (!this.view.boards.size || ![...this.view.boards.values()].some((b) => b.counted.length || b.passes.length)) return;
    const recent = [...this.active].filter(([, t]) => this.real() - t < ACTIVE_MS).map(([u]) => u);
    const delay = responderDelay(this.me, [...recent, this.me], asker, this.random());
    if (delay === null) return;
    this.digestTimer = setTimeout(() => {
      this.digestTimer = null;
      this.lastDigestAt = this.real();
      void this.room.send(EV.digest, this.digest(re)).catch(() => undefined);
    }, delay);
  }

  /** For tests and the debug hook: is a digest answer waiting? */
  get digestScheduled() { return this.digestTimer !== null; }

  // ------------------------------------------------------------ cache + ledger

  private saveCacheSoon() {
    if (this.cacheTimer || !this.loaded) return;
    this.cacheTimer = setTimeout(() => {
      this.cacheTimer = null;
      this.saveJSON(`polly.room.${this.scope}`, { d: buildDigest([...this.view.boards.values()]), ...(this.configRaw ? { cfg: this.configRaw } : {}) });
    }, 1500);
  }

  /** My ledger as it would be written now. */
  ledgerContent() {
    const v = this.view;
    const recentBoards = [...v.boards.values()].filter((b) => b.counted.length || b.passes.length).sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, LEDGER_RECENT);
    return buildLedger(this.now(), [...v.summaries.values()], recentBoards.map(digestDay), this.name(this.me));
  }

  private ledgerSoon(ms = 3000) {
    if (!this.loaded || this.ledgerTimer) return;
    const wait = Math.max(ms, LEDGER_EVERY_MS - (this.real() - this.lastLedgerAt));
    this.ledgerTimer = setTimeout(() => { this.ledgerTimer = null; void this.writeLedger(); }, wait);
  }

  /** Writes my own ledger when its days changed (state, or timeline when state is blocked). */
  async writeLedger(): Promise<boolean> {
    if (!this.settled()) { this.ledgerSoon(SETTLE_MS); return false; }
    const c = this.ledgerContent();
    if (!c.days.length && !c.recent.length) return false;
    const sig = JSON.stringify([c.days, c.recent, c.name ?? ""]);
    const key = `polly.ledger.${this.scope}`;
    if (this.loadJSON<string>(key, "") === sig) return false;
    this.lastLedgerAt = this.real();
    if (!this.stateBlocked && canSendState(this.power, this.me, EV.ledger, this.creators) !== false) {
      try { await this.room.sendState(EV.ledger, this.me, c); this.saveJSON(key, sig); return true; } catch { this.stateBlocked = true; }
    }
    try { await this.room.send(EV.ledger, c); this.saveJSON(key, sig); return true; } catch { return false; }
  }

  // ------------------------------------------------------------ medals

  private checkMedals(initial: boolean) {
    const earned = earnedMedals(this.me, this.view);
    const lang = this.uiLang();
    const fresh: MedalId[] = [];
    for (const id of earned) {
      this.reporter.medal(id, lang);
      if (!this.medalsSeen.has(id)) { this.medalsSeen.add(id); fresh.push(id); }
    }
    if (fresh.length) {
      this.saveJSON(`polly.medals.${this.scope}`, [...this.medalsSeen]);
      if (!initial) this.emit({ k: "medal", ids: fresh });
    }
    const p = progressFor(this.view);
    if (this.view.crew.book.length || earned.size) this.reporter.progress(p.stars, p.level);
  }
  earned(): Set<MedalId> { return earnedMedals(this.me, this.view); }

  /** The last day this device celebrated (solve or miss), so a reload does not cheer twice. */
  cheered(): string { return this.loadJSON<string>(`polly.cheered.${this.scope}`, ""); }
  /** Practice words of this device, newest last, kept across reloads so a new round never repeats one lately seen. */
  practised(): string[] {
    const v = this.loadJSON<unknown>(`polly.practised.${this.scope}`, []);
    return Array.isArray(v) ? v.filter((w): w is string => typeof w === "string").slice(-PRACTICE_MEMORY) : [];
  }
  rememberPractice(word: string) {
    this.saveJSON(`polly.practised.${this.scope}`, [...this.practised().filter((w) => w !== word), word].slice(-PRACTICE_MEMORY));
  }
  setCheered(day: string) { this.saveJSON(`polly.cheered.${this.scope}`, day); }
}

/** This device's time zone (the default for a first room setting). */
export function localZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
}
