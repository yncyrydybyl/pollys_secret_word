/*
 * Polly's squawk-back: per letter crisp (right spot), wobbly (elsewhere in the word) or swallowed
 * (not there, or every copy already accounted for). Two passes, crisp first. Computed locally from
 * (secret, guess); it never travels over the network.
 */

export type Mark = "crisp" | "wobbly" | "swallowed";
export const MARK_RANK: Record<Mark, number> = { swallowed: 0, wobbly: 1, crisp: 2 };

export function feedback(secret: string, guess: string): Mark[] {
  const s = [...secret], g = [...guess];
  const out: Mark[] = g.map(() => "swallowed");
  const left = new Map<string, number>();
  for (let i = 0; i < g.length; i++) {
    if (g[i] === s[i]) out[i] = "crisp";
    else left.set(s[i]!, (left.get(s[i]!) ?? 0) + 1);
  }
  for (let i = 0; i < g.length; i++) {
    if (out[i] === "crisp") continue;
    const n = left.get(g[i]!) ?? 0;
    if (n > 0) {
      out[i] = "wobbly";
      left.set(g[i]!, n - 1);
    }
  }
  return out;
}

export const countCrisp = (marks: readonly Mark[]) => marks.filter((m) => m === "crisp").length;

/** Best mark known per letter (for tinting the keyboard). */
export function keyTints(lines: readonly { word: string; marks: readonly Mark[] }[]): Map<string, Mark> {
  const best = new Map<string, Mark>();
  for (const { word, marks } of lines) {
    [...word].forEach((ch, i) => {
      const m = marks[i]!;
      const cur = best.get(ch);
      if (!cur || MARK_RANK[m] > MARK_RANK[cur]) best.set(ch, m);
    });
  }
  return best;
}

/** Crew card symbols: sun = crisp, coconut = wobbly, wave = swallowed. */
export const CARD_SYMBOL: Record<Mark, string> = { crisp: "☀️", wobbly: "🥥", swallowed: "🌊" };
