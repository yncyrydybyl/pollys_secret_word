import { describe, expect, it } from "vitest";
import { addDays, earnedMedals, featherWeekProgress, foldRoom, MEDALS, personalStats, progressFor, secretFor, starsFor, type RoomEvent } from "../src";
import { A, at, B, BERLIN, C, D, E, guess, pass, ROOM, wrongWords } from "./helpers";

const DAY = "2026-12-27";
const S = (d: string) => secretFor(ROOM, "en", d);
const W = (d: string) => wrongWords(ROOM, "en", d, 12);
const view = (events: RoomEvent[], day = DAY) => foldRoom({ roomId: ROOM, config: BERLIN, events, ledgers: [], now: at(`${day}T22:00`) });

/** A solved day: `before` wrong guesses by the given people, then `solver` solves. */
function solvedDay(day: string, before: string[], solver: string, hour = 9): RoomEvent[] {
  const w = W(day);
  const evs = before.map((who, i) => guess(who, day, w[i]!, at(`${day}T${String(hour).padStart(2, "0")}:${String(i).padStart(2, "0")}`)));
  evs.push(guess(solver, day, S(day), at(`${day}T${String(hour).padStart(2, "0")}:30`)));
  return evs;
}

describe("medals", () => {
  it("defines 11 medals with EN and DE names", () => {
    expect(MEDALS).toHaveLength(11);
    for (const m of MEDALS) expect(m.en && m.de && m.icon).toBeTruthy();
  });
  it("first cracker, polly said it, early bird for a quick solve", () => {
    const v = view(solvedDay(DAY, [A], B));
    expect([...earnedMedals(B, v)].sort()).toEqual(["early_bird", "first_cracker", "polly_said_it"]);
    expect([...earnedMedals(A, v)].sort()).toEqual(["early_bird", "first_cracker"]);
    expect(earnedMedals(C, v).size).toBe(0);
  });
  it("golden beak for 3+ crisp letters on a guess that did not solve", () => {
    const secret = S(DAY);
    const near = wrongWords(ROOM, "en", DAY, 2000).find((w) => [...w].filter((c, i) => c === secret[i]).length >= 3)!;
    const v = view([guess(A, DAY, near, at(`${DAY}T09:00`))]);
    expect(earnedMedals(A, v).has("golden_beak")).toBe(true);
    expect(earnedMedals(B, view(solvedDay(DAY, [], B))).has("golden_beak")).toBe(false);
  });
  it("crew mind needs 4 different guessers, photo finish the 8th cracker", () => {
    const v = view(solvedDay(DAY, [A, B, C, A, B, C, D], D));
    for (const who of [A, B, C, D]) {
      expect(earnedMedals(who, v).has("crew_mind")).toBe(true);
      expect(earnedMedals(who, v).has("photo_finish")).toBe(true);
    }
    expect(earnedMedals(E, v).has("crew_mind")).toBe(false);
    expect(earnedMedals(A, view(solvedDay(DAY, [A, B], C))).has("crew_mind")).toBe(false);
  });
  it("generous beak when the passed cracker solved the day", () => {
    const w = W(DAY);
    const evs = [pass(A, B, DAY, at(`${DAY}T08:00`)), guess(B, DAY, w[0]!, at(`${DAY}T09:00`)), guess(B, DAY, w[1]!, at(`${DAY}T09:01`)), guess(B, DAY, S(DAY), at(`${DAY}T09:02`))];
    expect(earnedMedals(A, view(evs)).has("generous_beak")).toBe(true);
    // B solving with an own cracker does not count
    const own = [pass(A, B, DAY, at(`${DAY}T08:00`)), guess(B, DAY, S(DAY), at(`${DAY}T09:00`))];
    expect(earnedMedals(A, view(own)).has("generous_beak")).toBe(false);
  });
  it("feather week at a 7-day streak and sulk buster after a miss", () => {
    const evs: RoomEvent[] = [];
    const start = addDays(DAY, -8);
    // day 0 missed by C, then 7 solved days by A; B joins on the 7th
    evs.push(guess(C, start, W(start)[0]!, at(`${start}T10:00`)));
    for (let i = 1; i <= 7; i++) {
      const d = addDays(start, i);
      evs.push(...solvedDay(d, i === 7 ? [B] : [], A));
    }
    const v = view(evs, addDays(start, 7));
    expect(v.crew.streak).toBe(7);
    expect(featherWeekProgress(v)).toBe(7);
    expect(earnedMedals(A, v).has("feather_week")).toBe(true);
    expect(earnedMedals(B, v).has("feather_week")).toBe(true);
    expect(earnedMedals(C, v).has("feather_week")).toBe(false);
    expect(earnedMedals(A, v).has("sulk_buster")).toBe(true);
    expect(earnedMedals(B, v).has("sulk_buster")).toBe(false);
  });
  it("bookworm when the book reaches 30 words", () => {
    const evs: RoomEvent[] = [];
    const start = addDays(DAY, -40);
    for (let i = 0; i < 40; i += 1) if (i % 4 !== 3) evs.push(...solvedDay(addDays(start, i), [], i === 38 ? B : A));
    const v = view(evs, addDays(start, 39));
    expect(v.crew.book.length).toBe(30);
    expect(earnedMedals(A, v).has("bookworm")).toBe(false); // the 30th word was cracked by B alone
    expect(earnedMedals(B, v).has("bookworm")).toBe(true);
    expect(earnedMedals(A, v).has("old_salt")).toBe(false);
  });
});

describe("progress and stats", () => {
  it("stars are 0..3 by crackers used", () => {
    expect([0, 1, 4, 5, 6, 7, 8, 9].map(starsFor)).toEqual([0, 3, 3, 2, 2, 1, 1, 0]);
  });
  it("progress = book size and stars of the last solved day", () => {
    expect(progressFor(view(solvedDay(DAY, [A, A, B, B, C], C)))).toEqual({ stars: 2, level: 1 });
    expect(progressFor(view([]))).toEqual({ stars: 0, level: 0 });
  });
  it("personal stats count fed crackers, solves, crisp letters and passes", () => {
    const v = view([pass(C, A, DAY, at(`${DAY}T07:00`)), ...solvedDay(DAY, [A, B], A)]);
    expect(personalStats(A, v)).toMatchObject({ fed: 2, solves: 1, passesGiven: 0 });
    expect(personalStats(A, v).crisp).toBeGreaterThanOrEqual(5);
    expect(personalStats(C, v).passesGiven).toBe(1);
  });
});
