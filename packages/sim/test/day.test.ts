import { describe, expect, it } from "vitest";
import { buildDay, buildDigest, checkGuess, crackersFor, digestEvents, isAccepted, parseDigest, passesLeft, poolLeft, secretFor, type DayBoard, type RoomEvent } from "../src";
import { A, at, B, BERLIN, BERLIN_DE, C, D, E, guess, pass, ROOM, shuffled, soloGuess, wrongWords } from "./helpers";

const DAY = "2026-12-27";
const SECRET = secretFor(ROOM, "en", DAY);
const W = wrongWords(ROOM, "en", DAY, 20);
const build = (events: RoomEvent[], now?: number) => buildDay({ roomId: ROOM, day: DAY, config: BERLIN, events, ...(now !== undefined ? { now } : {}) });
const reasons = (b: DayBoard) => b.rejected.map((r) => r.reason);

describe("buildDay: crackers and the cap", () => {
  it("counts up to 2 guesses per member before 18:00", () => {
    const b = build([guess(A, DAY, W[0]!, at(`${DAY}T09:00`)), guess(A, DAY, W[1]!, at(`${DAY}T09:01`)), guess(A, DAY, W[2]!, at(`${DAY}T09:02`))]);
    expect(b.counted.map((g) => g.word)).toEqual([W[0], W[1]]);
    expect(reasons(b)).toEqual(["cap"]);
    expect(crackersFor(b, A, at(`${DAY}T10:00`))).toBe(0);
    expect(crackersFor(b, B, at(`${DAY}T10:00`))).toBe(2);
    expect(poolLeft(b)).toBe(6);
  });
  it("lifts the cap from 18:00:00 local, not at 17:59:59", () => {
    const evs = [guess(A, DAY, W[0]!, at(`${DAY}T09:00`)), guess(A, DAY, W[1]!, at(`${DAY}T09:01`)), guess(A, DAY, W[2]!, at(`${DAY}T17:59:59.999`)), guess(A, DAY, W[3]!, at(`${DAY}T18:00:00.000`))];
    const b = build(evs);
    expect(b.counted.map((g) => g.word)).toEqual([W[0], W[1], W[3]]);
    expect(b.counted[2]!.evening).toBe(true);
    expect(reasons(b)).toEqual(["cap"]);
    expect(crackersFor(b, A, at(`${DAY}T17:59:59.999`))).toBe(0);
    expect(crackersFor(b, A, at(`${DAY}T18:00`))).toBe(5);
  });
  it("closes the pool at 8 counted guesses: the 9th dozes off and the day is missed", () => {
    const evs = [A, B, C, D].flatMap((who, i) => [guess(who, DAY, W[i * 2]!, at(`${DAY}T1${i}:00`)), guess(who, DAY, W[i * 2 + 1]!, at(`${DAY}T1${i}:30`))]);
    evs.push(guess(E, DAY, SECRET, at(`${DAY}T15:00`)));
    const b = build(evs);
    expect(b.counted).toHaveLength(8);
    expect(b.state).toBe("missed");
    expect(reasons(b)).toEqual(["dozed"]);
    expect(poolLeft(b)).toBe(0);
  });
  it("stops counting after the solve", () => {
    const b = build([guess(A, DAY, W[0]!, at(`${DAY}T09:00`)), guess(B, DAY, SECRET, at(`${DAY}T09:05`)), guess(C, DAY, W[1]!, at(`${DAY}T09:06`))]);
    expect(b.state).toBe("solved");
    expect(b.solvedBy).toBe(B);
    expect(b.counted).toHaveLength(2);
    expect(reasons(b)).toEqual(["dozed"]);
    expect(b.counted[1]!.marks.every((m) => m === "crisp")).toBe(true);
  });
  it("settles a race for the last cracker by (ts, event id) the same way everywhere", () => {
    const base = [A, B, C].flatMap((who, i) => [guess(who, DAY, W[i * 2]!, at(`${DAY}T1${i}:00`)), guess(who, DAY, W[i * 2 + 1]!, at(`${DAY}T1${i}:30`))]);
    base.push(guess(D, DAY, W[6]!, at(`${DAY}T19:00`)));
    const t = at(`${DAY}T19:30`);
    const race = [guess(D, DAY, W[7]!, t, "$zzz"), guess(E, DAY, SECRET, t, "$aaa")];
    for (let s = 0; s < 20; s++) {
      const b = build(shuffled([...base, ...race], s));
      expect(b.state).toBe("solved");
      expect(b.solvedBy).toBe(E);
      expect(b.rejected.map((r) => [r.ev.id, r.reason])).toEqual([["$zzz", "dozed"]]);
    }
  });
});

describe("buildDay: the solo rule", () => {
  it("a player alone in the room can use the whole jar in the morning", () => {
    const evs = W.slice(0, 9).map((w, i) => soloGuess(A, DAY, w, at(`${DAY}T09:0${i}`)));
    const b = build(evs);
    expect(b.counted).toHaveLength(8);
    expect(b.counted.every((g) => g.alone && !g.evening)).toBe(true);
    expect(b.state).toBe("missed");
    expect(reasons(b)).toEqual(["dozed"]);
  });
  it("crackersFor and checkGuess give the whole jar only when alone and nobody else fed", () => {
    const b = build([soloGuess(A, DAY, W[0]!, at(`${DAY}T09:00`)), soloGuess(A, DAY, W[1]!, at(`${DAY}T09:01`))]);
    const t = at(`${DAY}T10:00`);
    expect(crackersFor(b, A, t)).toBe(0);
    expect(crackersFor(b, A, t, true)).toBe(6);
    expect(checkGuess(b, A, W[2]!, t, (w) => isAccepted("en", w), true)).toEqual({ ok: true });
    expect(checkGuess(b, A, W[2]!, t, (w) => isAccepted("en", w))).toEqual({ ok: false, reason: "no-crackers" });
    const withB = build([guess(B, DAY, W[5]!, at(`${DAY}T08:00`)), soloGuess(A, DAY, W[0]!, at(`${DAY}T09:00`)), soloGuess(A, DAY, W[1]!, at(`${DAY}T09:01`))]);
    expect(crackersFor(withB, A, t, true)).toBe(0);
  });
  it("the flag stops working once somebody else feeds; earlier solo guesses still count", () => {
    const evs = [
      soloGuess(A, DAY, W[0]!, at(`${DAY}T09:00`)), soloGuess(A, DAY, W[1]!, at(`${DAY}T09:01`)), soloGuess(A, DAY, W[2]!, at(`${DAY}T09:02`)),
      guess(B, DAY, W[3]!, at(`${DAY}T10:00`)),
      soloGuess(A, DAY, W[4]!, at(`${DAY}T11:00`)),
    ];
    for (let s = 0; s < 10; s++) {
      const b = build(shuffled(evs, s));
      expect(b.counted.map((g) => g.word)).toEqual([W[0], W[1], W[2], W[3]]);
      expect(reasons(b)).toEqual(["cap"]);
    }
  });
  it("a guess without the flag is capped as before, even if nobody else fed", () => {
    const b = build([soloGuess(A, DAY, W[0]!, at(`${DAY}T09:00`)), soloGuess(A, DAY, W[1]!, at(`${DAY}T09:01`)), guess(A, DAY, W[2]!, at(`${DAY}T09:02`))]);
    expect(reasons(b)).toEqual(["cap"]);
  });
  it("a digest carries the flag, so a newcomer rebuilds the same board", () => {
    const b = build(W.slice(0, 5).map((w, i) => soloGuess(A, DAY, w, at(`${DAY}T09:0${i}`))));
    const d = parseDigest(JSON.parse(JSON.stringify(buildDigest([b]))))!;
    const re = build(digestEvents(d.days));
    expect(re.counted.map((g) => g.word)).toEqual(b.counted.map((g) => g.word));
    expect(re.counted).toHaveLength(5);
  });
});

describe("buildDay: passes", () => {
  it("a pass gives the receiver a third cracker and takes one from the giver", () => {
    const b = build([pass(A, B, DAY, at(`${DAY}T08:00`)), ...[0, 1, 2].map((i) => guess(B, DAY, W[i]!, at(`${DAY}T09:0${i}`))), guess(A, DAY, W[3]!, at(`${DAY}T10:00`)), guess(A, DAY, W[4]!, at(`${DAY}T10:01`))]);
    expect(b.passes).toHaveLength(1);
    expect(b.counted.map((g) => g.sender)).toEqual([B, B, B, A]);
    expect(reasons(b)).toEqual(["cap"]);
    expect(b.members[B]!.from).toEqual([A]);
  });
  it("limits passes to 2 given and 2 received", () => {
    const b = build([
      pass(A, B, DAY, at(`${DAY}T08:00`)), pass(A, C, DAY, at(`${DAY}T08:01`)), pass(A, D, DAY, at(`${DAY}T08:02`)),
      pass(C, E, DAY, at(`${DAY}T08:03`)), pass(D, E, DAY, at(`${DAY}T08:04`)), pass(B, E, DAY, at(`${DAY}T08:05`)),
    ]);
    expect(b.passes.map((p) => `${p.sender}>${p.to}`)).toEqual([`${A}>${B}`, `${A}>${C}`, `${C}>${E}`, `${D}>${E}`]);
    expect(reasons(b)).toEqual(["limit", "limit"]);
  });
  it("a pass needs a spare cracker of the giver's own", () => {
    const b = build([guess(A, DAY, W[0]!, at(`${DAY}T08:00`)), guess(A, DAY, W[1]!, at(`${DAY}T08:01`)), pass(A, B, DAY, at(`${DAY}T08:02`))]);
    expect(b.passes).toHaveLength(0);
    expect(reasons(b)).toEqual(["cap"]);
    const b2 = build([guess(A, DAY, W[0]!, at(`${DAY}T08:00`)), pass(A, B, DAY, at(`${DAY}T08:01`))]);
    expect(b2.passes).toHaveLength(1);
    expect(passesLeft(b2, A, at(`${DAY}T09:00`))).toBe(0);
    expect(crackersFor(b2, A, at(`${DAY}T09:00`))).toBe(0);
  });
  it("passes do nothing after 18:00", () => {
    const b = build([pass(A, B, DAY, at(`${DAY}T18:00`))]);
    expect(reasons(b)).toEqual(["evening"]);
    expect(passesLeft(b, A, at(`${DAY}T18:00`))).toBe(0);
  });
  it("a pass to yourself or to a non-mxid is invalid", () => {
    const b = build([pass(A, A, DAY, at(`${DAY}T08:00`)), { id: "$x", sender: A, ts: at(`${DAY}T08:00`), type: "pass", content: { v: 1, day: DAY, to: "bob" } }]);
    expect(reasons(b)).toEqual(["invalid", "invalid"]);
  });
  it("a received pass can be passed on (and counted again)", () => {
    const b = build([pass(A, B, DAY, at(`${DAY}T08:00`)), pass(B, C, DAY, at(`${DAY}T08:01`)), pass(B, D, DAY, at(`${DAY}T08:02`))]);
    expect(b.passes).toHaveLength(3);
    expect(crackersFor(b, B, at(`${DAY}T09:00`))).toBe(1);
  });
});

describe("buildDay: validity, late events and the day end", () => {
  it("rejects words that are not accepted or in the wrong language", () => {
    const b = buildDay({ roomId: ROOM, day: DAY, config: BERLIN_DE, events: [guess(A, DAY, "CRANE", at(`${DAY}T09:00`)), guess(A, DAY, "katze", at(`${DAY}T09:01`)), guess(A, DAY, "KATZE", at(`${DAY}T09:02`))] });
    expect(b.counted.map((g) => g.word)).toEqual(["KATZE"]);
    expect(reasons(b)).toEqual(["invalid", "invalid"]);
  });
  it("rejects a guess that reached the server after midnight as late", () => {
    const b = build([guess(A, DAY, W[0]!, at("2026-12-28T00:00:01"))]);
    expect(reasons(b)).toEqual(["late"]);
    expect(b.counted).toHaveLength(0);
  });
  it("ignores events that claim another day", () => {
    expect(build([guess(A, "2026-12-26", W[0]!, at(`${DAY}T09:00`))]).rejected).toHaveLength(0);
  });
  it("drops duplicate event ids", () => {
    const g = guess(A, DAY, W[0]!, at(`${DAY}T09:00`), "$same");
    expect(build([g, { ...g }]).counted).toHaveLength(1);
  });
  it("ends an unsolved day as missed with guesses, napped without", () => {
    const next = at("2026-12-28T00:00:01");
    expect(build([guess(A, DAY, W[0]!, at(`${DAY}T09:00`))], next).state).toBe("missed");
    expect(build([], next).state).toBe("napped");
    expect(build([guess(A, DAY, W[0]!, at(`${DAY}T09:00`))], at(`${DAY}T23:59`)).state).toBe("open");
    expect(crackersFor(build([], next), A, next)).toBe(0);
  });
  it("UI pre-check explains why a guess cannot be fed", () => {
    const b = build([guess(A, DAY, W[0]!, at(`${DAY}T09:00`))]);
    const acc = (w: string) => isAccepted("en", w);
    expect(checkGuess(b, A, "QQQQQ", at(`${DAY}T09:10`), acc)).toEqual({ ok: false, reason: "unknown" });
    expect(checkGuess(b, A, W[0]!, at(`${DAY}T09:10`), acc)).toEqual({ ok: false, reason: "repeat" });
    expect(checkGuess(b, A, "ABC", at(`${DAY}T09:10`), acc)).toEqual({ ok: false, reason: "length" });
    expect(checkGuess(b, A, W[1]!, at(`${DAY}T09:10`), acc)).toEqual({ ok: true });
  });
});

describe("buildDay: order independence", () => {
  it("gives the same board for 200 shuffles of a busy day", () => {
    const evs: RoomEvent[] = [
      pass(A, B, DAY, at(`${DAY}T07:00`)), pass(C, B, DAY, at(`${DAY}T07:00`), "$p-same-ts"),
      ...[0, 1, 2, 3].map((i) => guess(B, DAY, W[i]!, at(`${DAY}T08:0${i}`))),
      guess(A, DAY, W[4]!, at(`${DAY}T09:00`)), guess(A, DAY, W[5]!, at(`${DAY}T09:00`), "$a-same-ts"),
      guess(D, DAY, W[6]!, at(`${DAY}T17:59:59.999`)), guess(D, DAY, W[7]!, at(`${DAY}T17:59:59.999`), "$d-same-ts"), guess(D, DAY, W[8]!, at(`${DAY}T18:00`)),
      guess(E, DAY, SECRET, at(`${DAY}T19:00`)), guess(C, DAY, W[9]!, at(`${DAY}T19:00:01`)),
      guess(C, DAY, "XXXXX", at(`${DAY}T19:00:02`)), guess(C, DAY, W[10]!, at("2026-12-28T00:00:05")),
    ];
    const ref = JSON.stringify(build(evs));
    for (let s = 1; s <= 200; s++) expect(JSON.stringify(build(shuffled(evs, s)))).toBe(ref);
  });
});
