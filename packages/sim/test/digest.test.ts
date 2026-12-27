import { describe, expect, it } from "vitest";
import {
  buildDay, buildDigest, buildLedger, digestEvents, mergeClaims, mergeEvents, needsSync, parseDigest, parseLedger, responderDelay, secretFor,
  type KnownEvent,
} from "../src";
import { A, at, B, BERLIN, C, guess, pass, ROOM, wrongWords } from "./helpers";

const DAY = "2026-12-27";
const W = wrongWords(ROOM, "en", DAY, 10);
const SECRET = secretFor(ROOM, "en", DAY);
const EVS = [pass(A, B, DAY, at(`${DAY}T08:00`)), guess(B, DAY, W[0]!, at(`${DAY}T09:00`)), guess(B, DAY, W[1]!, at(`${DAY}T09:01`)), guess(B, DAY, W[2]!, at(`${DAY}T09:02`)), guess(B, DAY, W[3]!, at(`${DAY}T09:03`)), guess(C, DAY, SECRET, at(`${DAY}T12:00`))];

describe("digest", () => {
  it("round-trips: a newcomer rebuilds the same board from a digest alone", () => {
    const full = buildDay({ roomId: ROOM, day: DAY, config: BERLIN, events: EVS });
    const d = parseDigest(JSON.parse(JSON.stringify(buildDigest([full], "$hello"))))!;
    expect(d.re).toBe("$hello");
    const rebuilt = buildDay({ roomId: ROOM, day: DAY, config: BERLIN, events: digestEvents(d.days) });
    expect(rebuilt.counted).toEqual(full.counted);
    expect(rebuilt.passes).toEqual(full.passes);
    expect(rebuilt.state).toBe("solved");
    expect(rebuilt.rejected.map((r) => r.reason)).toEqual(["cap"]);
  });
  it("validates and caps everything", () => {
    expect(parseDigest(null)).toBeNull();
    expect(parseDigest({ v: 2, days: [] })).toBeNull();
    const evil = {
      v: 1,
      re: "has space",
      days: [
        ...Array.from({ length: 40 }, (_, i) => ({ day: `2026-11-${String((i % 28) + 1).padStart(2, "0")}`, guesses: [], passes: [] })),
      ],
    };
    const p = parseDigest(evil)!;
    expect(p.re).toBeUndefined();
    expect(p.days.length).toBeLessThanOrEqual(28);
    const one = parseDigest({
      v: 1,
      days: [{ day: DAY, guesses: [...Array(30)].map((_, i) => [A, "CRANE", 1000 + i, `$e${i}`]).concat([["nope", "CRANE", 1, "$x"], [A, "CRANE", -1, "$y"], [A, "X".repeat(50), 1, "$z"]]), passes: [[A, "bad", 1, "$p"], [A, B, 2, "$q"]] }],
    })!;
    expect(one.days[0]!.guesses).toHaveLength(12);
    expect(one.days[0]!.passes).toEqual([[A, B, 2, "$q"]]);
  });
  it("merges add-only by event id; room copies win over digest copies", () => {
    const known = new Map<string, KnownEvent>();
    expect(mergeEvents(known, EVS, "digest")).toBe(EVS.length);
    expect(mergeEvents(known, EVS, "digest")).toBe(0);
    expect(mergeEvents(known, EVS.slice(0, 2), "room")).toBe(2);
    expect(mergeEvents(known, EVS.slice(0, 2), "digest")).toBe(0);
    expect(known.get(EVS[0]!.id)!.src).toBe("room");
    expect(mergeEvents(known, [{ id: "$bad", sender: "x", ts: 1, type: "guess", content: {} }], "room")).toBe(0);
  });
  it("picks responders by rank with a delay, at most 5 of them", () => {
    const users = ["@e:x", "@a:x", "@c:x", "@b:x", "@d:x", "@f:x", "@g:x"];
    expect(responderDelay("@a:x", users, "@g:x", 0)).toBe(500);
    expect(responderDelay("@b:x", users, "@g:x", 0)).toBe(3000);
    expect(responderDelay("@f:x", users, "@g:x", 0)).toBeNull();
    expect(responderDelay("@g:x", users, "@g:x", 0)).toBeNull();
    expect(responderDelay("@a:x", users, "@g:x", 1)).toBe(900);
  });
  it("asks for sync when alone or when ledgers know played days we do not", () => {
    const base = { today: DAY, eventDays: new Set([DAY]), claimedPlayed: new Set<string>(), otherPlayers: 2 };
    expect(needsSync(base)).toBe(false);
    expect(needsSync({ ...base, otherPlayers: 0 })).toBe(true);
    expect(needsSync({ ...base, claimedPlayed: new Set(["2026-12-20"]) })).toBe(true);
    expect(needsSync({ ...base, gapToday: true })).toBe(true);
  });
});

describe("ledger", () => {
  it("round-trips and caps days and recent digests", () => {
    const sums = Array.from({ length: 450 }, (_, i) => ({ day: `20${25 + Math.floor(i / 365)}-01-01`, status: "solved" as const, n: 3, word: "X", guessers: [], source: "events" as const }));
    const content = buildLedger(123, sums, [], "  Ana \u0007 the Brave Sailor of the Seven Clouds ");
    const l = parseLedger(JSON.parse(JSON.stringify(content)), A)!;
    expect(l.name).toBe("Ana  the Brave Sailor of");
    expect(l.days.size).toBeLessThanOrEqual(400);
    expect(parseLedger({ v: 1, ts: 1, days: [["2026-01-01", 1, 0], ["2026-01-02", 3, 1], ["2026-01-03", 0, 9], ["2026-01-04", 0, 2]], recent: "x" }, A)!.days.size).toBe(1);
    expect(parseLedger({ v: 1, ts: "now", days: [] }, A)).toBeNull();
  });
  it("merges claims by strength: solved > missed > napped", () => {
    const l1 = parseLedger({ v: 1, ts: 1, days: [["2026-12-01", 0, 3], ["2026-12-02", 0, 0]], recent: [] }, A)!;
    const l2 = parseLedger({ v: 1, ts: 2, days: [["2026-12-01", 1, 5], ["2026-12-02", 0, 2]], recent: [] }, B)!;
    const m = mergeClaims([l1, l2]);
    expect(m.get("2026-12-01")).toEqual({ status: "solved", n: 5 });
    expect(m.get("2026-12-02")).toEqual({ status: "missed", n: 2 });
    expect(mergeClaims([l2, l1])).toEqual(m);
  });
});
