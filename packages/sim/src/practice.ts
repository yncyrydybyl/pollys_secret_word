/*
 * Practice Perch: a fresh word from the answer list with 6 private crackers. Words the crew already
 * cracked (the book), today's secret and the words practised lately are left out, so a round is
 * never a replay. Local only: no events, no medals.
 */
import { feedback, type Mark } from "./feedback";
import { hash32, mulberry32, pick } from "./rng";
import { answers, isAccepted, normalizeWord, type Lang } from "./words";

export const PRACTICE_CRACKERS = 6;
/** How many recent practice words a new round avoids. */
export const PRACTICE_MEMORY = 50;

export interface Practice {
  lang: Lang;
  secret: string;
  lines: { word: string; marks: Mark[] }[];
  state: "open" | "solved" | "missed";
}

/**
 * Picks a practice word from the answer list, skipping `avoid` (book words, today's secret, recent
 * practice words). Deterministic by seed. Falls back to the whole list if everything is avoided.
 */
export function practiceWord(lang: Lang, avoid: Iterable<string>, seed: number): string {
  const skip = new Set(avoid);
  const all = answers(lang);
  const pool = all.filter((w) => !skip.has(w));
  const from = pool.length ? pool : all;
  return from[pick(mulberry32(hash32(`practice|${seed}`)), from.length)]!;
}

export function newPractice(lang: Lang, secret: string): Practice {
  return { lang, secret, lines: [], state: "open" };
}

export type PracticeResult = { ok: true; practice: Practice } | { ok: false; reason: "unknown" | "closed" };

export function practiceGuess(p: Practice, raw: string): PracticeResult {
  if (p.state !== "open") return { ok: false, reason: "closed" };
  const w = normalizeWord(p.lang, raw);
  if (!w || !isAccepted(p.lang, w)) return { ok: false, reason: "unknown" };
  const lines = [...p.lines, { word: w, marks: feedback(p.secret, w) }];
  const state = w === p.secret ? "solved" : lines.length >= PRACTICE_CRACKERS ? "missed" : "open";
  return { ok: true, practice: { ...p, lines, state } };
}
