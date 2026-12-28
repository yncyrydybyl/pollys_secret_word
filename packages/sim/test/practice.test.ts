import { describe, expect, it } from "vitest";
import { answers, buildDay, crewCard, newPractice, practiceGuess, practiceWord, secretFor } from "../src";
import { A, at, B, BERLIN, guess, ROOM, wrongWords } from "./helpers";

describe("practice perch", () => {
  it("draws answers, deterministic by seed, and spreads over many words", () => {
    for (const lang of ["en", "de"] as const) {
      expect(answers(lang)).toContain(practiceWord(lang, [], 1));
      expect(practiceWord(lang, [], 7)).toBe(practiceWord(lang, [], 7));
      expect(new Set(Array.from({ length: 40 }, (_, i) => practiceWord(lang, [], i))).size).toBeGreaterThan(30);
    }
  });
  it("never repeats an avoided word (book, today's secret, recent rounds)", () => {
    for (const lang of ["en", "de"] as const) {
      const seen: string[] = [];
      for (let i = 0; i < 60; i++) {
        const w = practiceWord(lang, seen, 1000 + i);
        expect(seen).not.toContain(w);
        seen.push(w);
      }
    }
    const all = answers("en");
    expect(practiceWord("en", all.slice(1), 3)).toBe(all[0]);
    expect(all).toContain(practiceWord("en", all, 3));
  });
  it("6 private crackers, solve or miss", () => {
    let p = newPractice("en", "CLOUD");
    expect(practiceGuess(p, "qqqqq")).toEqual({ ok: false, reason: "unknown" });
    for (const w of ["APPLE", "BERRY", "CHAIR", "DAISY", "EAGLE"]) {
      const r = practiceGuess(p, w);
      if (!r.ok) throw new Error(w);
      p = r.practice;
    }
    expect(p.state).toBe("open");
    const last = practiceGuess(p, "cloud");
    expect(last.ok && last.practice.state).toBe("solved");
    const miss = practiceGuess(p, "FLAME");
    expect(miss.ok && miss.practice.state).toBe("missed");
    if (miss.ok) expect(practiceGuess(miss.practice, "CLOUD")).toEqual({ ok: false, reason: "closed" });
  });
});

describe("crew card", () => {
  it("is spoiler-free text with symbols and initials, no tiles", () => {
    const day = "2026-12-27";
    const w = wrongWords(ROOM, "en", day, 3);
    const b = buildDay({ roomId: ROOM, day, config: BERLIN, events: [guess(A, day, w[0]!, at(`${day}T09:00`)), guess(B, day, secretFor(ROOM, "en", day), at(`${day}T10:00`))] });
    const card = crewCard(b, 6, 23, (m) => m[1]!.toUpperCase(), "en");
    const lines = card.split("\n");
    expect(lines[0]).toBe("Polly's Secret Word - 2026-12-27 - cracked in 2/8!");
    expect(lines[2]).toBe("☀️☀️☀️☀️☀️ B");
    expect(lines[3]).toBe("Streak 6 · Book 23");
    expect(card).not.toContain(secretFor(ROOM, "en", day));
    expect(crewCard(b, 6, 23, () => "A", "de")).toContain("Pollys Geheimwort");
  });
});
