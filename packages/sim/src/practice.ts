/*
 * Practice Perch: replay a word from the book (or a starter word) with 6 private crackers.
 * Local only: no events, no medals.
 */
import { feedback, type Mark } from "./feedback";
import { hash32, mulberry32, pick } from "./rng";
import { isAccepted, normalizeWord, type Lang } from "./words";

export const PRACTICE_CRACKERS = 6;
export const STARTERS: Record<Lang, readonly string[]> = {
  en: ["CLOUD", "PERCH", "SPOON", "OCEAN", "MANGO", "TULIP"],
  de: ["WOLKE", "ANKER", "INSEL", "SEGEL", "KATZE", "BIRNE"],
};

export interface Practice {
  lang: Lang;
  secret: string;
  lines: { word: string; marks: Mark[] }[];
  state: "open" | "solved" | "missed";
}

/** Picks the practice word from the book words (or starters when the book has fewer than 3). */
export function practiceWord(lang: Lang, bookWords: readonly string[], seed: number): string {
  const pool = bookWords.length >= 3 ? bookWords : STARTERS[lang];
  return pool[pick(mulberry32(hash32(`practice|${seed}`)), pool.length)]!;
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
