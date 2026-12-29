/*
 * The room: Matrix (matrix-widget-api) or local (BroadcastChannel + localStorage, for dev, tests
 * and opening the URL outside a Matrix client). Room data model: GAME.md §6.1, types in caps.ts.
 *
 *   io.pollys_secret_word.config  state ""        room language + time zone (with history)
 *   io.pollys_secret_word.ledger  state <mxid>    each player's own cache of finished days
 *   io.pollys_secret_word.guess   timeline        a cracker fed to Polly
 *   io.pollys_secret_word.pass    timeline        a cracker passed to a crewmate
 *   io.pollys_secret_word.perch   timeline        "I am thinking at the perch" (soft, 20 s)
 *   io.pollys_secret_word.hello   timeline        "I miss history, please send a digest"
 *   io.pollys_secret_word.digest  timeline        the catch-up answer
 *
 * Read only: m.room.member (names, membership for passes), m.room.power_levels (key "").
 * Only in Element Web/Desktop: io.element.widgets.layout (key "") for the maximise fallback.
 */
import { WidgetApi, WidgetApiToWidgetAction, type IWidgetApiRequest, type IRoomEvent } from "matrix-widget-api";
import { capabilitiesFor, MEMBER } from "./caps";
import type { Clock } from "./clock";

export { EV, NS, POWER, MEMBER, CREATE, LAYOUT, layoutCapable } from "./caps";

/**
 * The client that hosts the widget, from the MSC2873 `clientId` URL template variable:
 * io.element.web (Element Web/Desktop), io.element.marcade (Marcade Player), io.element.android.x
 * (Element X / cabinet). Empty when the URL lacks it.
 */
export const clientIdOf = (q: URLSearchParams) => q.get("clientId") ?? q.get("client_id") ?? "";

/**
 * Own user id and display name from the URL. Besides the documented userId/displayName, accept the
 * raw template names (matrix_user_id, matrix_display_name): the Marcade Player's Apps path fills
 * its own template when a catalog add_widget_url has no query, and then userId would be missing.
 */
export const userOf = (q: URLSearchParams): { me: string; name: string } => {
  const me = q.get("userId") ?? q.get("matrix_user_id") ?? "";
  return { me, name: q.get("displayName") ?? q.get("matrix_display_name") ?? me };
};

export interface RoomEvent {
  type: string;
  sender: string;
  content: Record<string, unknown>;
  event_id: string;
  ts: number;
  state_key?: string;
}

export interface Room {
  readonly mode: "matrix" | "local";
  readonly me: string;
  readonly widgetId: string;
  readonly clientId: string;
  /** Room id from the URL ("" if missing; "local" offline). Keys the per-room cache and the secret. */
  readonly roomId: string;
  myName: string;
  ready: Promise<boolean>;
  /** stateKey: only that key (needed when the capability is limited to one key). */
  readState(type: string, stateKey?: string): Promise<RoomEvent[]>;
  readTimeline(type: string, limit: number): Promise<RoomEvent[]>;
  sendState(type: string, key: string, content: object): Promise<void>;
  send(type: string, content: object): Promise<{ event_id: string }>;
  onEvent(cb: (e: RoomEvent) => void): void;
  names: Map<string, string>;
  onLanguage?: (cb: (lang?: string) => void) => void;
  /** Matrix only: whether the client approved a capability (false before the handshake). */
  has?: (cap: string) => boolean;
  /** Matrix only: a Marcade host action such as io.marcade.medal; other hosts refuse it. */
  marcade?: (action: string, data: object) => Promise<unknown>;
}

export const toEv = (e: IRoomEvent | Record<string, unknown>): RoomEvent | null => {
  const o = e as Record<string, unknown>;
  if (typeof o.type !== "string" || typeof o.sender !== "string") return null;
  const c = o.content;
  return {
    type: o.type,
    sender: o.sender,
    content: (c && typeof c === "object" && !Array.isArray(c) ? c : {}) as Record<string, unknown>,
    event_id: String(o.event_id ?? ""),
    ts: Number(o.origin_server_ts ?? 0),
    state_key: typeof o.state_key === "string" ? o.state_key : undefined,
  };
};

/**
 * Keeps only the newest event per (type, state_key), by origin_server_ts (later in the list wins a
 * tie). Hosts differ: next.marcade.app answers read_events with state history newest first
 * (join, then the older invite), Element with the current state only. Order of the input does not matter.
 */
export function latestState(events: RoomEvent[]): RoomEvent[] {
  const out = new Map<string, RoomEvent>();
  for (const e of events) {
    if (e.state_key === undefined) continue;
    const k = `${e.type}|${e.state_key}`;
    const cur = out.get(k);
    if (!cur || e.ts >= cur.ts) out.set(k, e);
  }
  return [...out.values()];
}

/** Display names from m.room.member, shared by both room kinds (an older event never overrides a newer one). */
function noteMember(names: Map<string, string>, e: RoomEvent, seen?: Map<string, number>): void {
  if (e.type !== MEMBER || !e.state_key) return;
  if (seen) {
    const prev = seen.get(e.state_key);
    if (prev !== undefined && e.ts < prev) return;
    seen.set(e.state_key, e.ts);
  }
  const n = e.content.displayname;
  if (typeof n === "string" && n.trim()) names.set(e.state_key, n.trim().slice(0, 40));
}

// ---------------------------------------------------------------- Matrix

export class MatrixRoom implements Room {
  readonly mode = "matrix" as const;
  readonly me: string;
  readonly widgetId: string;
  readonly clientId: string;
  readonly roomId: string;
  myName: string;
  ready: Promise<boolean>;
  names = new Map<string, string>();
  private nameTs = new Map<string, number>();
  private subs: ((e: RoomEvent) => void)[] = [];
  /** Events that arrive before anybody listens (Element pushes the room state once, right after the
   *  capabilities are approved, often before the store is up). Flushed to the first listener. */
  private buf: RoomEvent[] | null = [];
  private langSubs: ((l?: string) => void)[] = [];

  /** Must run synchronously at module load: Element sends its capabilities request once, on iframe load. */
  constructor(private api: WidgetApi, q: URLSearchParams, private clock?: Clock) {
    const u = userOf(q);
    this.me = u.me;
    this.myName = u.name;
    this.widgetId = q.get("widgetId") ?? q.get("matrix_widget_id") ?? "";
    this.clientId = clientIdOf(q);
    this.roomId = q.get("roomId") ?? q.get("matrix_room_id") ?? "";
    api.requestCapabilities(capabilitiesFor(this.clientId));
    const ack = (ev: CustomEvent<IWidgetApiRequest>) => { ev.preventDefault(); api.transport.reply(ev.detail, {}); };
    api.on(`action:${WidgetApiToWidgetAction.SendEvent}`, (ev: CustomEvent<IWidgetApiRequest>) => {
      ack(ev);
      const e = toEv(ev.detail.data as unknown as Record<string, unknown>);
      if (e) { if (e.state_key === undefined) this.clock?.observe(e.ts); this.emit(e); }
    });
    api.on(`action:${WidgetApiToWidgetAction.UpdateState}`, (ev: CustomEvent<IWidgetApiRequest>) => {
      ack(ev);
      const st = (ev.detail.data as { state?: unknown[] }).state ?? [];
      for (const raw of st) { const e = toEv(raw as Record<string, unknown>); if (e) this.emit(e); }
    });
    api.on(`action:${WidgetApiToWidgetAction.ThemeChange}`, ack);
    api.on(`action:${WidgetApiToWidgetAction.WidgetConfig}`, ack);
    api.on(`action:${WidgetApiToWidgetAction.LanguageChange}`, (ev: CustomEvent<IWidgetApiRequest>) => {
      ack(ev);
      const l = (ev.detail.data as { lang?: string }).lang;
      this.langSubs.forEach((f) => f(l));
    });
    api.transport.timeoutSeconds = 30;
    api.start();
    api.sendContentLoaded().catch(() => undefined);
    this.ready = new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 60_000);
      api.once("ready", () => { clearTimeout(timer); resolve(true); });
    });
    void this.ready.then((ok) => { if (ok) void this.loadNames(); });
  }

  marcade(action: string, data: object): Promise<unknown> {
    return this.api.transport.send(action, data as Record<string, unknown>);
  }

  private emit(e: RoomEvent) {
    noteMember(this.names, e, this.nameTs);
    if (e.type === MEMBER && e.state_key === this.me && this.names.has(this.me)) this.myName = this.names.get(this.me)!;
    if (this.buf) { if (this.buf.length < 2000) this.buf.push(e); return; }
    this.subs.forEach((f) => f(e));
  }

  private async loadNames() {
    try {
      for (const e of await this.readState(MEMBER)) {
        noteMember(this.names, e, this.nameTs);
        if (this.subs.length) this.subs.forEach((f) => f(e));
      }
      if (this.names.has(this.me)) this.myName = this.names.get(this.me)!;
    } catch { /* names are cosmetic */ }
  }

  onLanguage(cb: (l?: string) => void) { this.langSubs.push(cb); }

  async readState(type: string, stateKey?: string) {
    const r = await this.api.readStateEvents(type, 200, stateKey);
    return latestState(r.map(toEv).filter((e): e is RoomEvent => !!e));
  }
  async readTimeline(type: string, limit: number) {
    const r = await this.api.readRoomEvents(type, limit);
    return r.map(toEv).filter((e): e is RoomEvent => !!e && e.state_key === undefined);
  }
  async sendState(type: string, key: string, content: object) {
    await this.api.sendStateEvent(type, key, content);
  }
  async send(type: string, content: object) {
    const r = await this.api.sendRoomEvent(type, content);
    return { event_id: r.event_id ?? "" };
  }
  onEvent(cb: (e: RoomEvent) => void) {
    this.subs.push(cb);
    const b = this.buf;
    if (b) { this.buf = null; for (const e of b) this.subs.forEach((f) => f(e)); }
  }
  has(cap: string) { return this.api.hasCapability(cap); }
}

// ---------------------------------------------------------------- local

export const LOCAL_LOG = "polly.local.log";
export const LOCAL_CHANNEL = "pollys-secret-word";
export const LOCAL_MAX = 1500;
export const LOCAL_DEFAULT_ROOM = "!polly:local";

/** Room id for `&room=<name>` ("!polly:local" without it). */
export const localRoomId = (q: URLSearchParams): string => {
  const n = (q.get("room") ?? "").replace(/[^\w-]/g, "").slice(0, 32);
  return n ? `!${n}:local` : LOCAL_DEFAULT_ROOM;
};
/** Each local room has its own event log and BroadcastChannel; the default room keeps the plain names. */
export const localLogKey = (roomId: string) => roomId === LOCAL_DEFAULT_ROOM ? LOCAL_LOG : `${LOCAL_LOG}:${roomId}`;
export const localChannelName = (roomId: string) => roomId === LOCAL_DEFAULT_ROOM ? LOCAL_CHANNEL : `${LOCAL_CHANNEL}:${roomId}`;

/** Storage as the local room needs it (localStorage in the browser, a Map in tests). */
export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

type Logged = RoomEvent & { sender_name?: string };

/** `name` → a stable local mxid, e.g. "Mia B." → @mia-b:local */
export const localMxid = (name: string) => `@${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "guest"}:local`;

/**
 * Offline room for dev and multi-tab tests: `?mode=local&name=A` and `&name=B` in two tabs share
 * one event log (localStorage) and see each other's events live (BroadcastChannel). `&room=<name>`
 * gives a separate log and channel, so local rooms in one browser profile never mix. The own echo
 * arrives asynchronously, like a Matrix remote echo, with the (possibly fake) clock as server ts.
 */
export class LocalRoom implements Room {
  readonly mode = "local" as const;
  readonly me: string;
  readonly widgetId = "";
  readonly roomId: string;
  readonly clientId: string;
  myName: string;
  ready = Promise.resolve(true);
  names = new Map<string, string>();
  private ch: BroadcastChannel | null = null;
  private subs: ((e: RoomEvent) => void)[] = [];
  private seq = 0;
  private readonly logKey: string;

  constructor(q: URLSearchParams, private now: () => number = () => Date.now(), private kv: KV = localStorage, channel?: BroadcastChannel | null) {
    this.clientId = clientIdOf(q);
    this.roomId = localRoomId(q);
    this.logKey = localLogKey(this.roomId);
    let name = q.get("name")?.trim().slice(0, 24);
    if (!name) {
      name = kv.getItem("polly.local.name") ?? "";
      if (!name) {
        name = `Deckhand ${Math.floor(Math.random() * 900 + 100)}`;
        kv.setItem("polly.local.name", name);
      }
    }
    this.myName = name;
    this.me = localMxid(name);
    this.names.set(this.me, name);
    for (const e of this.log()) if (e.sender_name) this.names.set(e.sender, e.sender_name);
    try {
      this.ch = channel === undefined ? new BroadcastChannel(localChannelName(this.roomId)) : channel;
      if (this.ch) this.ch.onmessage = (m: MessageEvent) => {
        const e = m.data as Logged;
        if (!e || typeof e.type !== "string") return;
        if (e.sender_name) this.names.set(e.sender, e.sender_name);
        this.subs.forEach((f) => f(e));
      };
    } catch { /* single tab */ }
    // tell the other tabs who we are (they list us as a crewmate for passes)
    this.append({ type: MEMBER, sender: this.me, state_key: this.me, content: { membership: "join", displayname: name }, event_id: this.newId(), ts: this.now() }, false);
  }

  private log(): Logged[] {
    try {
      const l = JSON.parse(this.kv.getItem(this.logKey) ?? "[]") as unknown;
      return Array.isArray(l) ? (l as Logged[]) : [];
    } catch { return []; }
  }
  private append(e: Logged, echo = true) {
    e.sender_name = this.myName;
    const l = this.log();
    l.push(e);
    try { this.kv.setItem(this.logKey, JSON.stringify(l.slice(-LOCAL_MAX))); } catch { /* full */ }
    try { this.ch?.postMessage(e); } catch { /* closed */ }
    if (echo) setTimeout(() => this.subs.forEach((f) => f(e)), 30);
  }
  private newId() {
    return `$local-${this.now().toString(36)}-${(this.seq++).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }
  async readState(type: string, stateKey?: string) {
    const latest = new Map<string, RoomEvent>();
    for (const e of this.log()) if (e.type === type && e.state_key !== undefined && (stateKey === undefined || e.state_key === stateKey)) latest.set(e.state_key, e);
    return [...latest.values()];
  }
  async readTimeline(type: string, limit: number) {
    return this.log().filter((e) => e.type === type && e.state_key === undefined).slice(-limit).reverse();
  }
  async sendState(type: string, key: string, content: object) {
    this.append({ type, sender: this.me, content: { ...content } as Record<string, unknown>, event_id: this.newId(), ts: this.now(), state_key: key });
  }
  async send(type: string, content: object) {
    const e = { type, sender: this.me, content: { ...content } as Record<string, unknown>, event_id: this.newId(), ts: this.now() };
    this.append(e);
    return { event_id: e.event_id };
  }
  onEvent(cb: (e: RoomEvent) => void) { this.subs.push(cb); }
}

// ---------------------------------------------------------------- boot

/** Matrix mode when embedded with a widget id (and not forced local). Synchronous on purpose. */
export function connectRoom(q: URLSearchParams, clock: Clock, local = isLocal(q)): Room {
  if (!local) {
    const widgetId = q.get("widgetId") ?? q.get("matrix_widget_id")!;
    let origin: string | null = null;
    try { const p = q.get("parentUrl"); if (p) { const o = new URL(p).origin; origin = o !== "null" ? o : null; } } catch { /* keep null */ }
    return new MatrixRoom(new WidgetApi(widgetId, origin), q, clock);
  }
  return new LocalRoom(q, () => clock.now());
}

export function isLocal(q: URLSearchParams): boolean {
  const widgetId = q.get("widgetId") ?? q.get("matrix_widget_id");
  return q.get("mode") === "local" || !widgetId || window.parent === window;
}
