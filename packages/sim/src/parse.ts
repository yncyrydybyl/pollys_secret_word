/*
 * Validation of untrusted room content. Everything from the room goes through here before the
 * engine looks at it; anything odd is dropped, never trusted.
 */
import { isDay } from "./time";
import { isAccepted, normalizeWord, type Lang } from "./words";

export const PROTOCOL = 1;
export const MAX_ID = 255;

export function isMxid(s: unknown): s is string {
  return typeof s === "string" && s.length <= MAX_ID && /^@[^\s:]+:[^\s]+$/.test(s);
}

export function isEventId(s: unknown): s is string {
  return typeof s === "string" && s.length >= 2 && s.length <= MAX_ID && /^[^\s]+$/.test(s);
}

const obj = (c: unknown): Record<string, unknown> | null => (c && typeof c === "object" && !Array.isArray(c) ? (c as Record<string, unknown>) : null);

/** The `day` a timeline event claims, or null. Cheap pre-filter for grouping. */
export function claimedDay(content: unknown): string | null {
  const c = obj(content);
  return c && isDay(c.day) ? c.day : null;
}

export interface GuessContent {
  v: 1;
  day: string;
  word: string;
  /** The sender saw nobody else in the room when feeding (solo rule, GAME.md §3.2). */
  alone?: true;
}

/** A guess is valid only as an accepted word of the day's language. */
export function parseGuess(content: unknown, lang: Lang): { day: string; word: string; alone: boolean } | null {
  const c = obj(content);
  if (!c || c.v !== PROTOCOL || !isDay(c.day) || typeof c.word !== "string" || c.word.length > 10) return null;
  const word = normalizeWord(lang, c.word);
  if (!word || word !== c.word || !isAccepted(lang, word)) return null;
  return { day: c.day, word, alone: c.alone === true };
}

export interface PassContent {
  v: 1;
  day: string;
  to: string;
}

/**
 * A pass names another user. Whether `to` is a room member is checked by the UI when sending only:
 * membership differs between clients, so the board must not depend on it.
 */
export function parsePass(content: unknown, sender: string): { day: string; to: string } | null {
  const c = obj(content);
  if (!c || c.v !== PROTOCOL || !isDay(c.day) || !isMxid(c.to) || c.to === sender) return null;
  return { day: c.day, to: c.to };
}

export function parsePerch(content: unknown): { day: string } | null {
  const c = obj(content);
  return c && c.v === PROTOCOL && isDay(c.day) ? { day: c.day } : null;
}

export function parseHello(content: unknown): boolean {
  const c = obj(content);
  return !!c && c.v === PROTOCOL;
}

/** Display name from a ledger, trimmed and capped. */
export function cleanName(x: unknown): string | undefined {
  if (typeof x !== "string") return undefined;
  const s = x.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 24);
  return s || undefined;
}
