/*
 * Catch-up for late joiners and partial history (GAME.md §6.4). A digest lists the guesses and
 * passes of recent days with their original sender, ts and event id. Receivers validate and cap
 * everything and only ever add events they did not know (by event id).
 */
import { byTsId, type DayBoard, type RoomEvent } from "./day";
import { claimedDay, isEventId, isMxid, PROTOCOL } from "./parse";
import { isDay } from "./time";

export const DIGEST_DAYS = 30;
export const DIGEST_GUESSES = 12; // 8 counted + 4 rejected
export const DIGEST_REJECTED = 4;
export const DIGEST_PASSES = 16;

/** sender, word, ts, event id, and 1 when the guess carried the solo flag (GAME.md §3.2). */
export type DigestGuess = [string, string, number, string] | [string, string, number, string, 1];

export interface DigestDay {
  day: string;
  guesses: DigestGuess[];
  passes: [string, string, number, string][];
}

export interface DigestContent {
  v: 1;
  re?: string;
  days: DigestDay[];
}

const wordOf = (c: unknown) => (c && typeof c === "object" ? (c as { word?: unknown }).word : undefined);
const aloneOf = (c: unknown) => !!c && typeof c === "object" && (c as { alone?: unknown }).alone === true;
const toOf = (c: unknown) => (c && typeof c === "object" ? (c as { to?: unknown }).to : undefined);

const guessEntry = (sender: string, word: string, ts: number, id: string, alone: boolean): DigestGuess =>
  alone ? [sender, word, ts, id, 1] : [sender, word, ts, id];

/** The digest entry for one day board (counted guesses, a few rejected ones, counted passes). */
export function digestDay(b: DayBoard): DigestDay {
  const rejected = b.rejected
    .filter((r) => r.ev.type === "guess" && r.reason !== "invalid" && typeof wordOf(r.ev.content) === "string")
    .slice(0, DIGEST_REJECTED)
    .map((r) => guessEntry(r.ev.sender, wordOf(r.ev.content) as string, r.ev.ts, r.ev.id, aloneOf(r.ev.content)));
  const guesses = [...b.counted.map((g) => guessEntry(g.sender, g.word, g.ts, g.id, g.alone)), ...rejected]
    .sort((a, b2) => a[2] - b2[2] || (a[3] < b2[3] ? -1 : a[3] > b2[3] ? 1 : 0))
    .slice(0, DIGEST_GUESSES);
  const passes = b.passes.slice(0, DIGEST_PASSES).map((p) => [p.sender, p.to, p.ts, p.id] as [string, string, number, string]);
  return { day: b.day, guesses, passes };
}

/** A digest of the most recent days that had any counted guess or pass. */
export function buildDigest(boards: readonly DayBoard[], re?: string, maxDays = DIGEST_DAYS): DigestContent {
  const days = boards
    .filter((b) => b.counted.length || b.passes.length)
    .sort((a, b) => (a.day < b.day ? 1 : -1))
    .slice(0, maxDays)
    .map(digestDay);
  return { v: 1, ...(re ? { re } : {}), days };
}

function entry(x: unknown, second: (s: unknown) => boolean): [string, string, number, string] | null {
  if (!Array.isArray(x) || (x.length !== 4 && x.length !== 5)) return null;
  const [a, b, ts, id] = x;
  if (!isMxid(a) || !second(b) || typeof ts !== "number" || !Number.isFinite(ts) || ts <= 0 || !isEventId(id)) return null;
  return [a, b as string, ts, id];
}

/** Validates and caps a digest; bad entries are dropped one by one. */
export function parseDigest(content: unknown): DigestContent | null {
  if (!content || typeof content !== "object") return null;
  const c = content as Record<string, unknown>;
  if (c.v !== PROTOCOL || !Array.isArray(c.days)) return null;
  const days: DigestDay[] = [];
  const seenDay = new Set<string>();
  for (const d of c.days.slice(0, DIGEST_DAYS)) {
    if (!d || typeof d !== "object") continue;
    const dd = d as Record<string, unknown>;
    if (!isDay(dd.day) || seenDay.has(dd.day)) continue;
    seenDay.add(dd.day);
    const guesses = (Array.isArray(dd.guesses) ? dd.guesses.slice(0, DIGEST_GUESSES) : [])
      .map((g): DigestGuess | null => {
        const e = entry(g, (w) => typeof w === "string" && w.length >= 5 && w.length <= 10);
        return e && Array.isArray(g) && g[4] === 1 ? [...e, 1] : e;
      })
      .filter((g): g is DigestGuess => !!g);
    const passes = (Array.isArray(dd.passes) ? dd.passes.slice(0, DIGEST_PASSES) : [])
      .map((p) => entry(p, isMxid))
      .filter((p): p is [string, string, number, string] => !!p);
    days.push({ day: dd.day, guesses, passes });
  }
  return { v: 1, ...(isEventId(c.re) ? { re: c.re } : {}), days };
}

/** Turns digest days back into room events (content shaped like the real events). */
export function digestEvents(days: readonly DigestDay[]): RoomEvent[] {
  const out: RoomEvent[] = [];
  for (const d of days) {
    for (const [sender, word, ts, id, alone] of d.guesses)
      out.push({ id, sender, ts, type: "guess", content: { v: 1, day: d.day, word, ...(alone === 1 ? { alone: true } : {}) } });
    for (const [sender, to, ts, id] of d.passes) out.push({ id, sender, ts, type: "pass", content: { v: 1, day: d.day, to } });
  }
  return out;
}

export interface KnownEvent extends RoomEvent {
  /** "room" events came from the timeline itself and win over digest copies with the same id. */
  src: "room" | "digest";
}

/** Add-only merge by event id. Returns how many events were added or upgraded to room copies. */
export function mergeEvents(known: Map<string, KnownEvent>, incoming: readonly RoomEvent[], src: "room" | "digest"): number {
  let n = 0;
  for (const e of incoming) {
    if (!isEventId(e.id) || !isMxid(e.sender) || !Number.isFinite(e.ts) || (e.type !== "guess" && e.type !== "pass")) continue;
    if (!claimedDay(e.content)) continue;
    const cur = known.get(e.id);
    if (!cur || (cur.src === "digest" && src === "room")) {
      known.set(e.id, { ...e, src });
      n++;
    }
  }
  return n;
}

/** Events sorted for storage / caching (oldest first). */
export const sortedEvents = (known: ReadonlyMap<string, KnownEvent>) => [...known.values()].sort(byTsId);

/**
 * Who answers a hello, and when: rank of active users by user id (excluding the asker),
 * 500 + rank * 2500 ms + jitter, nobody above rank 4. Returns null if `me` should stay quiet.
 */
export function responderDelay(me: string, active: readonly string[], asker: string, jitter01: number): number | null {
  const rank = [...new Set(active)].filter((u) => u !== asker).sort().indexOf(me);
  if (rank < 0 || rank > 4) return null;
  return 500 + rank * 2500 + Math.floor(Math.max(0, Math.min(1, jitter01)) * 400);
}

export interface SyncNeedInput {
  today: string;
  /** Days with counted guesses known from events. */
  eventDays: ReadonlySet<string>;
  /** Finished days other players' ledgers claim were played (solved or missed). */
  claimedPlayed: ReadonlySet<string>;
  /** Other players known from events or ledgers. */
  otherPlayers: number;
  /** Today has guesses whose earlier guesses are missing (e.g. a count gap seen by the store). */
  gapToday?: boolean;
}

/** True when this client should send a hello (the store rate-limits it). */
export function needsSync(i: SyncNeedInput): boolean {
  if (i.otherPlayers === 0) return true;
  if (i.gapToday) return true;
  for (const d of i.claimedPlayed) if (!i.eventDays.has(d) && d < i.today) return true;
  return false;
}
