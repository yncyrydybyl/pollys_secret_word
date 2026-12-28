/*
 * The heart of the game: one day's board from the room events. Every client sorts the same events
 * by (origin_server_ts, event_id) and walks them once with the same rules, so the board is the same
 * whatever order the events arrived in (GAME.md §6.2).
 */
import { configForDay, type ConfigEntry } from "./config";
import { feedback, type Mark } from "./feedback";
import { claimedDay, parseGuess, parsePass } from "./parse";
import { secretFor } from "./secret";
import { dayKey, isEvening } from "./time";
import type { Lang } from "./words";

export const POOL = 8;
export const BASE_CAP = 2;
export const MAX_GIVE = 2;
export const MAX_GET = 2;

/** A guess or pass as the room delivered it (or as a digest reported it). */
export interface RoomEvent {
  id: string;
  sender: string;
  ts: number;
  type: "guess" | "pass";
  content: unknown;
}

export interface CountedGuess {
  id: string;
  sender: string;
  ts: number;
  word: string;
  marks: Mark[];
  /** Sent from 18:00 local, when the cap is lifted. */
  evening: boolean;
  /** The guess carried the solo flag (`alone`); kept so digests can pass it on. */
  alone: boolean;
  /** The sender's counted guesses before this one (0 = their first cracker of the day). */
  nth: number;
}

export interface CountedPass {
  id: string;
  sender: string;
  to: string;
  ts: number;
}

export type RejectReason = "dozed" | "cap" | "late" | "invalid" | "limit" | "evening";
export type DayState = "open" | "solved" | "missed" | "napped";

export interface Rejected {
  ev: RoomEvent;
  reason: RejectReason;
}

export interface MemberDay {
  counted: number;
  passesIn: number;
  passesOut: number;
  /** Senders of the passes this member received, in order. */
  from: string[];
}

export interface DayBoard {
  day: string;
  lang: Lang;
  tz: string;
  secret: string;
  counted: CountedGuess[];
  passes: CountedPass[];
  rejected: Rejected[];
  solvedBy?: string;
  solvedAt?: number;
  state: DayState;
  members: Record<string, MemberDay>;
}

export interface BuildDayInput {
  roomId: string;
  day: string;
  config: readonly ConfigEntry[];
  events: readonly RoomEvent[];
  /** Server time estimate; decides whether the day has ended. Omit to leave an unsolved day open. */
  now?: number;
}

export const byTsId = (a: { ts: number; id: string }, b: { ts: number; id: string }) =>
  a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const member = (m: Record<string, MemberDay>, who: string): MemberDay =>
  (m[who] ??= { counted: 0, passesIn: 0, passesOut: 0, from: [] });

export const capOf = (m: MemberDay | undefined) => (m ? BASE_CAP + m.passesIn - m.passesOut : BASE_CAP);

/**
 * Solo rule (GAME.md §3.2): nobody but `who` has fed or passed (or been passed) a cracker today.
 * Together with the `alone` flag of a guess this lifts the cap, so a player alone in the room can
 * use the whole jar at any hour.
 */
export const onlyFeeder = (m: Record<string, MemberDay>, who: string) => Object.keys(m).every((k) => k === who);

export function buildDay(input: BuildDayInput): DayBoard {
  const { roomId, day } = input;
  const cfg = configForDay(input.config, day);
  const secret = secretFor(roomId, cfg.lang, day);
  const board: DayBoard = { day, lang: cfg.lang, tz: cfg.tz, secret, counted: [], passes: [], rejected: [], state: "open", members: {} };
  const seen = new Set<string>();
  const evs = input.events
    .filter((e) => claimedDay(e.content) === day && Number.isFinite(e.ts) && typeof e.id === "string" && typeof e.sender === "string")
    .filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)))
    .sort(byTsId);
  const m = board.members;
  const reject = (ev: RoomEvent, reason: RejectReason) => board.rejected.push({ ev, reason });

  for (const ev of evs) {
    const evDay = dayKey(ev.ts, cfg.tz);
    const evening = isEvening(ev.ts, cfg.tz);
    const closed = board.state === "solved" || board.counted.length >= POOL;
    if (ev.type === "guess") {
      const g = parseGuess(ev.content, cfg.lang);
      if (!g) { reject(ev, "invalid"); continue; }
      if (evDay > day) { reject(ev, "late"); continue; }
      if (evDay < day) { reject(ev, "invalid"); continue; }
      if (closed) { reject(ev, "dozed"); continue; }
      const me = member(m, ev.sender);
      if (!evening && me.counted >= capOf(me) && !(g.alone && onlyFeeder(m, ev.sender))) { reject(ev, "cap"); continue; }
      const marks = feedback(secret, g.word);
      board.counted.push({ id: ev.id, sender: ev.sender, ts: ev.ts, word: g.word, marks, evening, alone: g.alone, nth: me.counted });
      me.counted++;
      if (g.word === secret) {
        board.state = "solved";
        board.solvedBy = ev.sender;
        board.solvedAt = ev.ts;
      } else if (board.counted.length >= POOL) board.state = "missed";
    } else if (ev.type === "pass") {
      const p = parsePass(ev.content, ev.sender);
      if (!p) { reject(ev, "invalid"); continue; }
      if (evDay > day) { reject(ev, "late"); continue; }
      if (evDay < day) { reject(ev, "invalid"); continue; }
      if (closed) { reject(ev, "dozed"); continue; }
      if (evening) { reject(ev, "evening"); continue; }
      const giver = member(m, ev.sender);
      const taker = m[p.to];
      if (giver.passesOut >= MAX_GIVE || (taker?.passesIn ?? 0) >= MAX_GET) { reject(ev, "limit"); continue; }
      if (capOf(giver) - 1 - giver.counted < 0) { reject(ev, "cap"); continue; }
      const t = member(m, p.to);
      giver.passesOut++;
      t.passesIn++;
      t.from.push(ev.sender);
      board.passes.push({ id: ev.id, sender: ev.sender, to: p.to, ts: ev.ts });
    } else reject(ev, "invalid");
  }

  if (board.state === "open" && input.now !== undefined && dayKey(input.now, cfg.tz) > day) {
    board.state = board.counted.length > 0 ? "missed" : "napped";
  }
  return board;
}

/** Crackers left in the shared pool. */
export function poolLeft(b: DayBoard): number {
  return b.state === "solved" || b.state === "missed" || b.state === "napped" ? 0 : Math.max(0, POOL - b.counted.length);
}

/**
 * How many crackers `who` may feed at server time `ts`. The evening rule lifts the cap, and so does
 * the solo rule when `alone` (the sender sees nobody else in the room) and nobody else fed today.
 */
export function crackersFor(b: DayBoard, who: string, ts: number, alone = false): number {
  const pool = poolLeft(b);
  if (pool === 0 || dayKey(ts, b.tz) !== b.day) return 0;
  if (isEvening(ts, b.tz) || (alone && onlyFeeder(b.members, who))) return pool;
  const m = b.members[who];
  return Math.min(pool, Math.max(0, capOf(m) - (m?.counted ?? 0)));
}

/** Passes `who` can still give at `ts` (needs a spare cracker of their own, before 18:00). */
export function passesLeft(b: DayBoard, who: string, ts: number): number {
  if (poolLeft(b) === 0 || dayKey(ts, b.tz) !== b.day || isEvening(ts, b.tz)) return 0;
  const m = b.members[who];
  const spare = capOf(m) - (m?.counted ?? 0);
  return Math.max(0, Math.min(MAX_GIVE - (m?.passesOut ?? 0), spare));
}

/** Whether `to` may still receive a pass today. */
export function canReceive(b: DayBoard, to: string): boolean {
  return (b.members[to]?.passesIn ?? 0) < MAX_GET;
}

export type GuessCheck = { ok: true } | { ok: false; reason: "unknown" | "length" | "no-crackers" | "closed" | "repeat" };

/** UI pre-check before sending a guess (the room is still the judge). */
export function checkGuess(b: DayBoard, who: string, word: string, ts: number, accepted: (w: string) => boolean, alone = false): GuessCheck {
  if ([...word].length !== 5) return { ok: false, reason: "length" };
  if (poolLeft(b) === 0) return { ok: false, reason: "closed" };
  if (crackersFor(b, who, ts, alone) <= 0) return { ok: false, reason: "no-crackers" };
  if (!accepted(word)) return { ok: false, reason: "unknown" };
  if (b.counted.some((g) => g.word === word)) return { ok: false, reason: "repeat" };
  return { ok: true };
}

/** The guess that solved the day, if any. */
export const solvingGuess = (b: DayBoard): CountedGuess | undefined => (b.state === "solved" ? b.counted[b.counted.length - 1] : undefined);

export const guessersOf = (b: DayBoard): string[] => [...new Set(b.counted.map((g) => g.sender))];
