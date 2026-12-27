import { describe, expect, it } from "vitest";
import { addDays, answers, clearSecretCache, EPOCH, NO_REPEAT_DAYS, secretFor } from "../src";

describe("secretFor", () => {
  it("is deterministic per room, language and day (and survives a cache reset)", () => {
    const a = secretFor("!r:x", "en", "2026-12-27");
    clearSecretCache();
    expect(secretFor("!r:x", "en", "2026-12-27")).toBe(a);
    expect(answers("en")).toContain(a);
    expect(answers("de")).toContain(secretFor("!r:x", "de", "2026-12-27"));
  });
  it("gives different rooms different words", () => {
    const words = new Set(Array.from({ length: 40 }, (_, i) => secretFor(`!room${i}:x`, "en", "2027-03-03")));
    expect(words.size).toBeGreaterThan(30);
  });
  it("never repeats a word within 365 day keys in a room", () => {
    for (const lang of ["en", "de"] as const) {
      const last = new Map<string, number>();
      for (let i = 0; i < 800; i++) {
        const w = secretFor("!norepeat:x", lang, addDays(EPOCH, i));
        const l = last.get(w);
        if (l !== undefined) expect(i - l).toBeGreaterThan(NO_REPEAT_DAYS);
        last.set(w, i);
      }
    }
  });
  it("does not depend on the order days are asked in", () => {
    const later = secretFor("!order:x", "en", "2027-06-01");
    clearSecretCache();
    for (let i = 0; i < 10; i++) secretFor("!order:x", "en", addDays("2027-05-20", i));
    expect(secretFor("!order:x", "en", "2027-06-01")).toBe(later);
  });
  it("still answers for days before the epoch", () => {
    expect(answers("en")).toContain(secretFor("!r:x", "en", "2025-06-01"));
  });
});
