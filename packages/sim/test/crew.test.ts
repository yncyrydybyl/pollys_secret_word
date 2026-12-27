import { describe, expect, it } from "vitest";
import { addDays, crewState, nextTrick, pennants, skyFor, tricksFor, type DayStatus, type DaySummary } from "../src";

const T = "2027-01-20";
function sums(spec: string, end = T): Map<string, DaySummary> {
  // one char per day ending at `end`: S solved, M missed, N napped (explicit), . unknown (napped), O open
  const m = new Map<string, DaySummary>();
  const code: Record<string, DayStatus> = { S: "solved", M: "missed", N: "napped", O: "open" };
  [...spec].forEach((c, i) => {
    const day = addDays(end, i - spec.length + 1);
    if (c === ".") return;
    m.set(day, { day, status: code[c]!, n: c === "S" ? 4 : c === "M" ? 8 : 0, word: "WORDS", guessers: c === "N" ? [] : ["@a:x"], source: "events" });
  });
  return m;
}
const crew = (spec: string) => crewState("!r:x", sums(spec), T, () => "WORDS");

describe("streak", () => {
  it("counts solved days back to the first miss", () => {
    expect(crew("SSMSSS").streak).toBe(3);
    expect(crew("SSSSSS").streak).toBe(6);
  });
  it("skips napped and unknown days (frozen, not broken)", () => {
    expect(crew("SS.N.S").streak).toBe(3);
  });
  it("an unsolved today does not break it yet; a solved today counts", () => {
    expect(crew("SSO").streak).toBe(2);
    expect(crew("SSS").streak).toBe(3);
    expect(crew("SSM").streak).toBe(0);
  });
  it("tracks the best streak and the streak after every day", () => {
    const c = crew("SSSSMSS");
    expect(c.bestStreak).toBe(4);
    expect(c.streakAt.get(addDays(T, -3))).toBe(4);
    expect(c.streakAt.get(addDays(T, -2))).toBe(0);
  });
});

describe("mood", () => {
  it("is happy after a solve today or with a streak", () => {
    expect(crew("MS").mood).toBe("happy");
    expect(crew("SO").mood).toBe("happy");
  });
  it("sulks after a miss until the next solve, napped days do not help", () => {
    expect(crew("SMO").mood).toBe("sulking");
    expect(crew("SM..O").mood).toBe("sulking");
    expect(crew("SMS").mood).toBe("happy");
    expect(crew("SSM").mood).toBe("sulking");
  });
  it("is sleepy after 3 napped days with nothing to sulk about (even with a frozen streak)", () => {
    expect(crew("SSNNNO").mood).toBe("sleepy");
    expect(crew("SSNNO").mood).toBe("happy");
    expect(crew("SMNNNO").mood).toBe("sulking");
  });
  it("is idle in a fresh room", () => {
    expect(crewState("!r:x", new Map(), T, () => "WORDS").mood).toBe("idle");
  });
});

describe("book, tricks, pennants, sky", () => {
  it("adds a sticker page per solved day with a stable decoration seed", () => {
    const c = crew("SMSNS");
    expect(c.book.map((p) => p.day)).toEqual([addDays(T, -4), addDays(T, -2), T]);
    expect(c.book[0]!.deco).toBe(crew("SMSNS").book[0]!.deco);
    expect(c.bookAt.get(T)).toBe(3);
  });
  it("teaches tricks at 5, 10, 15, 20, 25, 30, 40, 50 words", () => {
    expect(tricksFor(4)).toHaveLength(0);
    expect(tricksFor(5).map((t) => t.id)).toEqual(["hat"]);
    expect(tricksFor(50)).toHaveLength(8);
    expect(nextTrick(31)!.id).toBe("bowtie");
    expect(nextTrick(50)).toBeUndefined();
  });
  it("hangs pennants, then flags per week", () => {
    expect(pennants(0)).toEqual({ small: 0, flags: 0 });
    expect(pennants(14)).toEqual({ small: 14, flags: 0 });
    expect(pennants(15)).toEqual({ small: 1, flags: 2 });
    expect(pennants(30)).toEqual({ small: 2, flags: 4 });
  });
  it("changes the sky with the best streak", () => {
    expect([0, 7, 14, 30].map(skyFor)).toEqual(["dawn", "day", "sunset", "aurora"]);
  });
  it("fills unknown past days as napped in the timeline", () => {
    const c = crew("S..S");
    expect(c.timeline.map((s) => s.status)).toEqual(["solved", "napped", "napped", "solved"]);
  });
});
