import { describe, expect, it } from "vitest";
import { addDays, buildDigest, buildLedger, digestDay, digestEvents, foldRoom, parseLedger, type RoomView } from "../src";
import { at, shuffled } from "./helpers";
import { simulateRoom } from "./sim";

function snapshot(v: RoomView) {
  return {
    today: v.today,
    boards: [...v.boards.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([d, b]) => [d, b.state, b.counted.map((g) => g.id), b.passes.map((p) => p.id), b.rejected.map((r) => [r.ev.id, r.reason])]),
    streak: v.crew.streak,
    best: v.crew.bestStreak,
    mood: v.crew.mood,
    book: v.crew.book.map((p) => [p.day, p.word, p.n]),
  };
}

describe("foldRoom: replay equality across clients", () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    it(`seed ${seed}: every arrival order gives the same view`, () => {
      const room = simulateRoom(seed, 40);
      const now = at(`${room.last}T21:00`);
      const ref = JSON.stringify(snapshot(foldRoom({ roomId: room.roomId, config: room.config, events: room.events, ledgers: [], now })));
      for (let s = 1; s <= 10; s++) {
        const v = foldRoom({ roomId: room.roomId, config: room.config, events: shuffled(room.events, s * 31 + seed), ledgers: [], now });
        expect(JSON.stringify(snapshot(v))).toBe(ref);
      }
    });
  }

  it("a late joiner with partial history + digest + ledger agrees on the recent boards, the streak and the book", () => {
    for (const seed of [11, 12, 13, 14]) {
      const room = simulateRoom(seed, 50);
      const now = at(`${room.last}T21:00`);
      const full = foldRoom({ roomId: room.roomId, config: room.config, events: room.events, ledgers: [], now });

      // The veteran writes a ledger (all finished days, recent digest) and answers a hello with a digest of 30 days.
      const boards = [...full.boards.values()];
      const recent = boards.filter((b) => b.day >= addDays(full.today, -13)).map(digestDay);
      const ledger = parseLedger(JSON.parse(JSON.stringify(buildLedger(now, [...full.crew.timeline].filter((s) => s.day < full.today), recent, "Ana"))), "@ana:x")!;
      const digest = buildDigest(boards);

      // The newcomer only saw the last day of timeline events.
      const seen = room.events.filter((e) => (e.content as { day: string }).day === room.last);
      const late = foldRoom({ roomId: room.roomId, config: room.config, events: [...seen, ...digestEventsOf(digest)], ledgers: [ledger], now });

      expect(late.crew.streak).toBe(full.crew.streak);
      expect(late.crew.mood).toBe(full.crew.mood);
      expect(late.crew.book.map((p) => p.day)).toEqual(full.crew.book.map((p) => p.day));
      expect(late.crew.book.map((p) => p.word)).toEqual(full.crew.book.map((p) => p.word));
      for (const d of digest.days) {
        const a = full.boards.get(d.day)!, b = late.boards.get(d.day)!;
        expect(b.counted).toEqual(a.counted);
        expect(b.state).toBe(a.state);
      }
    }
  });

  it("a ledger alone keeps the streak when history is gone", () => {
    const room = simulateRoom(21, 30);
    const now = at(`${room.last}T21:00`);
    const full = foldRoom({ roomId: room.roomId, config: room.config, events: room.events, ledgers: [], now });
    const ledger = parseLedger(buildLedger(now, full.crew.timeline.filter((s) => s.day < full.today), []), "@ben:x")!;
    const todayEvents = room.events.filter((e) => (e.content as { day: string }).day === full.today);
    const v = foldRoom({ roomId: room.roomId, config: room.config, events: todayEvents, ledgers: [ledger], now });
    expect(v.crew.streak).toBe(full.crew.streak);
    expect(v.crew.book.length).toBe(full.crew.book.length);
    expect(v.players.has("@ben:x")).toBe(true);
  });

  it("the simulator covers solved, missed and napped days", () => {
    const room = simulateRoom(3, 60);
    const v = foldRoom({ roomId: room.roomId, config: room.config, events: room.events, ledgers: [], now: at(`${room.last}T21:00`) });
    const states = new Set(v.crew.timeline.map((s) => s.status));
    for (const s of ["solved", "missed", "napped"]) expect(states).toContain(s);
  });

  it("an empty room is a calm first day", () => {
    const v = foldRoom({ roomId: "!new:x", config: [], events: [], ledgers: [], now: Date.UTC(2026, 11, 27, 12) });
    expect(v.today).toBe("2026-12-27");
    expect(v.todayBoard.state).toBe("open");
    expect(v.crew.streak).toBe(0);
    expect(v.crew.mood).toBe("idle");
  });
});

const digestEventsOf = (d: ReturnType<typeof buildDigest>) => digestEvents(d.days);
