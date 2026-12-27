/*
 * Seeded randomness for the sim. Never use Math.random or Date in packages/sim:
 * every client must reach the same result from the same room events.
 */

/** FNV-1a over the UTF-16 code units of a string, 32 bit unsigned. */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Scrambles a seed so that seeds 1, 2, 3 do not give correlated streams. */
export function mixSeed(seed: number): number {
  let x = (seed ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

/** A mulberry32 state that can live inside plain JSON state. */
export interface RngState {
  rng: number;
}

/** Next float in [0, 1), advancing the state in place. */
export function rnd(st: RngState): number {
  st.rng = (st.rng + 0x6d2b79f5) >>> 0;
  let t = st.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** A closure over a fresh mulberry32 state (bots, tools, tests). */
export function mulberry32(seed: number): () => number {
  const st: RngState = { rng: seed >>> 0 };
  return () => rnd(st);
}

export function createRng(seed: number): () => number {
  return mulberry32(mixSeed(seed));
}

/** Integer in [0, n). */
export function pick(next: () => number, n: number): number {
  return Math.floor(next() * n);
}

/** Deterministic in-place Fisher-Yates shuffle. */
export function shuffle<T>(arr: T[], next: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = pick(next, i + 1);
    const t = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = t;
  }
  return arr;
}
