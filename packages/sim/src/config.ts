/*
 * Room configuration (language + time zone). Only the latest `config` state event is readable, so
 * the event carries a short history (`prev`) of earlier settings. A change always starts at a day
 * key after the event, in every zone involved, so it never re-words or moves a running day.
 * One exception (GAME.md §3.1): the very first setting of a room (`first: true`, no history) may
 * start on the event's own day, so a German family does not have to play one English day first.
 * The UI only offers that while today has no counted guess.
 */
import { addDays, dayKey, isDay, isValidTz } from "./time";
import type { Lang } from "./words";

export interface ConfigEntry {
  since: string;
  lang: Lang;
  tz: string;
}

/** Content of `io.pollys_secret_word.config`. */
export interface ConfigContent {
  v: 1;
  lang: Lang;
  tz: string;
  since: string;
  prev?: [string, Lang, string][];
  /** First setting of the room, meant to start today (only honoured without `prev`). */
  first?: true;
}

export const DEFAULT_ENTRY: ConfigEntry = Object.freeze({ since: "2000-01-01", lang: "en", tz: "UTC" }) as ConfigEntry;
export const MAX_PREV = 8;

const isLang = (x: unknown): x is Lang => x === "en" || x === "de";

/**
 * Parses the config state event into a timeline of entries (oldest first, `since` strictly
 * increasing). Returns [] for broken content (defaults apply).
 */
export function parseConfig(content: unknown, ts: number): ConfigEntry[] {
  if (!content || typeof content !== "object") return [];
  const c = content as Record<string, unknown>;
  if (c.v !== 1 || !isLang(c.lang) || !isValidTz(c.tz) || !isDay(c.since) || !Number.isFinite(ts)) return [];
  const prev: ConfigEntry[] = [];
  if (Array.isArray(c.prev)) {
    for (const p of c.prev.slice(-MAX_PREV)) {
      if (Array.isArray(p) && isDay(p[0]) && isLang(p[1]) && isValidTz(p[2])) prev.push({ since: p[0], lang: p[1], tz: p[2] });
    }
  }
  prev.sort((a, b) => (a.since < b.since ? -1 : a.since > b.since ? 1 : 0));
  // The new setting starts after the event's day in its own zone, in UTC and in every older zone.
  // A first setting (no history: the room ran on the UTC default) may start on the room's current
  // UTC day, as long as its own zone is not behind UTC at that moment (then today is well defined).
  let since = c.since;
  if (c.first === true && !prev.length && startsToday(c.tz, ts)) {
    const u = dayKey(ts, "UTC");
    if (u > since) since = u;
  } else {
    for (const tz of new Set([c.tz, "UTC", ...prev.map((p) => p.tz)])) {
      const next = addDays(dayKey(ts, tz), 1);
      if (next > since) since = next;
    }
  }
  const out: ConfigEntry[] = [];
  for (const p of prev) if (p.since < since && (!out.length || p.since > out[out.length - 1]!.since)) out.push(p);
  out.push({ since, lang: c.lang, tz: c.tz });
  return out;
}

/** Can a first setting in zone `tz`, sent at `ts`, start today? Only when that zone's day is not behind UTC's. */
export function startsToday(tz: string, ts: number): boolean {
  return isValidTz(tz) && dayKey(ts, tz) >= dayKey(ts, "UTC");
}

/** The setting that rules a day. */
export function configForDay(entries: readonly ConfigEntry[], day: string): ConfigEntry {
  for (let i = entries.length - 1; i >= 0; i--) if (entries[i]!.since <= day) return entries[i]!;
  return DEFAULT_ENTRY;
}

/** Today's key for a server time: the zone itself depends on the day, so settle it in two steps. */
export function todayKey(entries: readonly ConfigEntry[], now: number): string {
  let day = dayKey(now, "UTC");
  for (let i = 0; i < 3; i++) {
    const next = dayKey(now, configForDay(entries, day).tz);
    if (next === day) break;
    day = next;
  }
  return day;
}

/**
 * Builds the content for a config change sent at server time `now` (approximate is fine).
 * `today`: the room's first setting starts today (ignored once the room has a setting).
 */
export function makeConfig(entries: readonly ConfigEntry[], lang: Lang, tz: string, now: number, today = false): ConfigContent {
  if (today && !entries.length && startsToday(tz, now)) return { v: 1, lang, tz, since: dayKey(now, "UTC"), first: true };
  let since = addDays(todayKey(entries, now), 1);
  const next = addDays(dayKey(now, tz), 1);
  if (next > since) since = next;
  const prev = entries.filter((e) => e.since < since).slice(-MAX_PREV).map((e) => [e.since, e.lang, e.tz] as [string, Lang, string]);
  return { v: 1, lang, tz, since, ...(prev.length ? { prev } : {}) };
}
