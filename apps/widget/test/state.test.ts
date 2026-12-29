import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answers, wordForDay, PRACTICE_MEMORY, type ConfigEntry } from "@polly/sim";
import { Clock } from "../src/net/clock";
import { EV } from "../src/net/caps";
import { Store, SETTLE_MS, type StoreEvent } from "../src/state";
import { FakeRoom, Hub, kv } from "./hub";

const T0 = Date.parse("2026-12-27T09:00:00Z"); // 10:00 in Berlin, but the room default is UTC
const ROOM = "!crew:example.org";
const DAY = "2026-12-27";
const secret = () => wordForDay(ROOM, [] as ConfigEntry[], DAY);
/** Accepted words that are not today's secret. */
const misses = () => answers("en").filter((w) => w !== secret()).slice(0, 20);

async function client(hub: Hub, me: string, name: string, random = 0) {
  const room = new FakeRoom(hub, me, name);
  const store = new Store(room, new Clock(), { kv: kv(), random: () => random });
  const events: StoreEvent[] = [];
  store.on((e) => events.push(e));
  await store.load();
  return { room, store, events };
}
const flush = () => vi.advanceTimersByTimeAsync(0);
const kinds = (evs: StoreEvent[], k: StoreEvent["k"]) => evs.filter((e) => e.k === k);

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T0); });
afterEach(() => { vi.useRealTimers(); });

describe("Store: feeding crackers", () => {
  it("keeps an own guess pending until the room echoes it, then both clients count it", async () => {
    const hub = new Hub();
    const a = await client(hub, "@ann:example.org", "Ann");
    const b = await client(hub, "@ben:example.org", "Ben");
    const w = misses()[0]!;
    expect(a.store.myCrackers()).toBe(2);
    expect(await a.store.feed(w.toLowerCase())).toEqual({ ok: true });
    expect(a.store.pending).toHaveLength(1);
    expect(a.store.myCrackers()).toBe(1);
    expect(a.store.board.counted).toHaveLength(0);
    hub.deliver();
    await flush();
    expect(a.store.pending).toHaveLength(0);
    expect(a.store.board.counted.map((g) => g.word)).toEqual([w]);
    expect(b.store.board.counted.map((g) => g.word)).toEqual([w]);
    expect(kinds(b.events, "squawk")).toHaveLength(1);
    expect(a.room.sent.find((s) => s.type === EV.guess)?.content).toEqual({ v: 1, day: DAY, word: w });
  });

  it("checks words before sending: unknown words, repeats and the 2-cracker cap send nothing", async () => {
    const hub = new Hub();
    const a = await client(hub, "@ann:example.org", "Ann");
    const [w1, w2, w3] = misses();
    expect(await a.store.feed("QQQQQ")).toEqual({ ok: false, reason: "unknown" });
    expect(await a.store.feed("ABC")).toEqual({ ok: false, reason: "length" });
    await a.store.feed(w1!);
    expect(await a.store.feed(w1!)).toEqual({ ok: false, reason: "repeat" });
    await a.store.feed(w2!);
    expect(await a.store.feed(w3!)).toEqual({ ok: false, reason: "no-crackers" });
    expect(a.room.sent.filter((s) => s.type === EV.guess)).toHaveLength(2);
  });

  it("gives the cracker back kindly when a send fails", async () => {
    const hub = new Hub();
    const a = await client(hub, "@ann:example.org", "Ann");
    a.room.failSend = true;
    await a.store.feed(misses()[0]!);
    expect(a.store.pending).toHaveLength(0);
    expect(a.store.myCrackers()).toBe(2);
    expect(kinds(a.events, "sendFailed")).toEqual([{ k: "sendFailed", what: "guess" }]);
  });

  it("settles the race for the last cracker by (server ts, event id) the same way everywhere", async () => {
    const hub = new Hub();
    const users = ["a", "b", "c", "d", "e"].map((x) => `@${x}:example.org`);
    const cs = [];
    for (const u of users) cs.push(await client(hub, u, u.slice(1, 2).toUpperCase()));
    const ws = misses();
    // 7 crackers eaten: a,b,c twice and d once
    let k = 0;
    for (const c of cs.slice(0, 3)) for (let i = 0; i < 2; i++) { await c.store.feed(ws[k++]!); vi.advanceTimersByTime(1000); }
    await cs[3]!.store.feed(ws[k++]!);
    hub.deliver();
    await flush();
    expect(cs[0]!.store.poolLeft()).toBe(1);
    // d and e both feed the 8th cracker; e's reaches the server first
    vi.advanceTimersByTime(1000);
    await cs[4]!.store.feed(ws[k++]!);
    await cs[3]!.store.feed(ws[k++]!);
    // d sees its own echo first, e's later (reverse delivery order)
    hub.deliver(undefined, true);
    await flush();
    const boards = cs.map((c) => c.store.board);
    for (const b of boards) {
      expect(b.counted).toHaveLength(8);
      expect(b.counted[7]!.sender).toBe(users[4]);
      expect(b.state).toBe("missed");
    }
    expect(kinds(cs[3]!.events, "rejected")).toEqual([{ k: "rejected", reason: "dozed", word: ws[8] }]);
    expect(kinds(cs[4]!.events, "rejected")).toHaveLength(0);
  });

  it("counts a solve and settles it only after a quiet grace period", async () => {
    const hub = new Hub();
    const a = await client(hub, "@ann:example.org", "Ann");
    await a.store.feed(secret());
    expect(a.store.settled()).toBe(false); // pending
    hub.deliver();
    await flush();
    expect(a.store.board.state).toBe("solved");
    expect(a.store.settled()).toBe(false);
    vi.advanceTimersByTime(SETTLE_MS);
    expect(a.store.settled()).toBe(true);
    expect(a.store.myCrackers()).toBe(0);
  });

  it("does not restart the settle wait when only a crewmate's ledger arrives", async () => {
    const hub = new Hub();
    const a = await client(hub, "@ann:example.org", "Ann");
    const b = await client(hub, "@ben:example.org", "Ben");
    await a.store.feed(secret());
    hub.deliver();
    await flush();
    expect(b.store.board.state).toBe("solved");
    vi.advanceTimersByTime(SETTLE_MS - 1000);
    expect(await a.store.writeLedger()).toBe(false); // not settled yet for Ann either
    vi.advanceTimersByTime(1000);
    expect(await a.store.writeLedger()).toBe(true);
    hub.deliver();
    await flush();
    expect(b.store.settled()).toBe(true);
  });
});

describe("Store: the solo rule", () => {
  const join = (hub: Hub, uid: string, name: string) => hub.stamp(uid, "m.room.member", { membership: "join", displayname: name }, uid);

  it("lets a player alone in the room use the whole jar in daytime, and flags the guesses", async () => {
    const hub = new Hub();
    join(hub, "@ann:example.org", "Ann");
    hub.queue = [];
    const a = await client(hub, "@ann:example.org", "Ann");
    expect(a.store.evening()).toBe(false);
    expect(a.store.alone()).toBe(true);
    expect(a.store.myCrackers()).toBe(8);
    const ws = misses().slice(0, 4);
    for (const w of ws) { expect(await a.store.feed(w)).toEqual({ ok: true }); hub.deliver(); await flush(); }
    expect(a.store.board.counted.map((g) => g.word)).toEqual(ws);
    expect(a.store.myCrackers()).toBe(4);
    const sent = a.room.sent.filter((s) => s.type === EV.guess).map((s) => s.content as { alone?: boolean });
    expect(sent.every((c) => c.alone === true)).toBe(true);
  });

  it("keeps the 2-cracker cap with a crewmate in the room, and when membership is unknown", async () => {
    const hub = new Hub();
    join(hub, "@ann:example.org", "Ann");
    join(hub, "@ben:example.org", "Ben");
    hub.queue = [];
    const a = await client(hub, "@ann:example.org", "Ann");
    expect(a.store.alone()).toBe(false);
    expect(a.store.myCrackers()).toBe(2);
    const lonely = await client(new Hub(), "@cy:example.org", "Cy");
    expect(lonely.store.alone()).toBe(false);
    expect(lonely.store.myCrackers()).toBe(2);
  });

  it("stops lifting the cap once a crewmate joins and feeds", async () => {
    const hub = new Hub();
    join(hub, "@ann:example.org", "Ann");
    hub.queue = [];
    const a = await client(hub, "@ann:example.org", "Ann");
    const ws = misses();
    for (const w of ws.slice(0, 3)) { await a.store.feed(w); hub.deliver(); await flush(); }
    expect(a.store.board.counted).toHaveLength(3);
    join(hub, "@ben:example.org", "Ben");
    const b = await client(hub, "@ben:example.org", "Ben");
    hub.deliver(); await flush();
    expect(a.store.alone()).toBe(false);
    expect(await b.store.feed(ws[5]!)).toEqual({ ok: true });
    hub.deliver(); await flush();
    expect(a.store.board.counted).toHaveLength(4);
    expect(a.store.myCrackers()).toBe(0);
    expect(await a.store.feed(ws[6]!)).toEqual({ ok: false, reason: "no-crackers" });
  });
});

describe("Store: before the room answers", () => {
  it("blocks feeding until loaded and marks a client that never connected", async () => {
    const hub = new Hub();
    const room = new FakeRoom(hub, "@ann:example.org", "Ann");
    room.ready = Promise.resolve(false);
    const store = new Store(room, new Clock(), { kv: kv() });
    expect(await store.feed(misses()[0]!)).toEqual({ ok: false, reason: "busy" });
    await store.load();
    expect(store.connected).toBe(false);
    expect(room.sent).toHaveLength(0); // no hello, no reads, nothing sent
  });
});

describe("Store: passes and perch", () => {
  it("passes a cracker to a crewmate who is a room member", async () => {
    const hub = new Hub();
    hub.stamp("@ann:example.org", "m.room.member", { membership: "join", displayname: "Ann" }, "@ann:example.org");
    hub.stamp("@ben:example.org", "m.room.member", { membership: "join", displayname: "Ben" }, "@ben:example.org");
    hub.queue = [];
    const a = await client(hub, "@ann:example.org", "Ann");
    const b = await client(hub, "@ben:example.org", "Ben");
    expect(a.store.passTargets()).toEqual(["@ben:example.org"]);
    expect(await a.store.pass("@nobody:example.org")).toBe(false);
    expect(await a.store.pass("@ben:example.org")).toBe(true);
    hub.deliver();
    await flush();
    expect(b.store.myCrackers()).toBe(3);
    expect(a.store.myCrackers()).toBe(1);
    expect(kinds(b.events, "passIn")).toEqual([{ k: "passIn", from: "@ann:example.org" }]);
  });

  it("sends a perch claim only when crackers are scarce, at most every 30 s, and shows others' for 20 s", async () => {
    const hub = new Hub();
    const a = await client(hub, "@ann:example.org", "Ann");
    const b = await client(hub, "@ben:example.org", "Ben");
    a.store.perch();
    expect(a.room.sent.filter((s) => s.type === EV.perch)).toHaveLength(0); // 8 left
    // eat 5 crackers from other people
    const ws = misses();
    for (let i = 0; i < 5; i++) hub.stamp(`@p${i}:example.org`, EV.guess, { v: 1, day: DAY, word: ws[i]! });
    hub.deliver();
    await flush();
    a.store.perch();
    a.store.perch();
    expect(a.room.sent.filter((s) => s.type === EV.perch)).toHaveLength(1);
    hub.deliver();
    await flush();
    expect(b.store.perchers()).toEqual(["@ann:example.org"]);
    vi.advanceTimersByTime(21_000);
    b.store.tick();
    expect(b.store.perchers()).toEqual([]);
  });
});

describe("Store: late joiners and catch-up", () => {
  it("asks with a hello when it knows nobody, and a peer answers with a digest that rebuilds the day", async () => {
    const hub = new Hub();
    const a = await client(hub, "@ann:example.org", "Ann");
    const ws = misses();
    await a.store.feed(ws[0]!);
    await a.store.feed(ws[1]!);
    hub.deliver();
    await flush();
    expect(a.store.board.counted).toHaveLength(2);
    // Cleo joins; her client cannot read the older timeline (E2EE newcomer / short timeline)
    const room = new FakeRoom(hub, "@cleo:example.org", "Cleo");
    hub.hideTimelineFrom.add(room);
    const c = new Store(room, new Clock(), { kv: kv(), random: () => 0 });
    await c.load();
    expect(c.board.counted).toHaveLength(0);
    expect(room.sent.map((s) => s.type)).toContain(EV.hello);
    hub.deliver();
    await flush();
    expect(a.store.digestScheduled).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(a.room.sent.some((s) => s.type === EV.digest)).toBe(true);
    hub.deliver();
    await flush();
    expect(c.board.counted.map((g) => g.word)).toEqual(a.store.board.counted.map((g) => g.word));
    expect(c.myCrackers()).toBe(2);
  });

  it("lets only one peer answer a hello: the later responder cancels when the first digest arrives", async () => {
    const hub = new Hub();
    const a = await client(hub, "@ann:example.org", "Ann");
    const b = await client(hub, "@ben:example.org", "Ben");
    hub.stamp("@ann:example.org", EV.guess, { v: 1, day: DAY, word: misses()[0]! });
    hub.stamp("@ben:example.org", EV.guess, { v: 1, day: DAY, word: misses()[1]! });
    hub.deliver();
    await flush();
    hub.stamp("@zoe:example.org", EV.hello, { v: 1 });
    hub.deliver();
    await flush();
    expect(a.store.digestScheduled && b.store.digestScheduled).toBe(true);
    await vi.advanceTimersByTimeAsync(1000); // ann (rank 0) answers at ~500 ms
    hub.deliver();
    await flush();
    await vi.advanceTimersByTimeAsync(10_000);
    const digests = hub.log.filter((e) => e.type === EV.digest);
    expect(digests.map((e) => e.sender)).toEqual(["@ann:example.org"]);
  });

  it("validates digests: junk entries are dropped, good ones merged add-only", async () => {
    const hub = new Hub();
    const a = await client(hub, "@ann:example.org", "Ann");
    const w = misses()[0]!;
    hub.stamp("@x:example.org", EV.digest, { v: 1, days: [{ day: DAY, guesses: [["@bob:example.org", w, T0 - 1000, "$real1"], ["not-an-mxid", w, 1, "$x"], ["@bob:example.org", w, "soon", "$y"]], passes: "nope" }, "junk"] });
    hub.stamp("@x:example.org", EV.digest, { v: 2, days: [] });
    hub.deliver();
    await flush();
    expect(a.store.board.counted.map((g) => g.id)).toEqual(["$real1"]);
    expect(a.store.known.get("$real1")?.src).toBe("digest");
  });

  it("rebuilds the streak from another player's ledger and caches events for a reload", async () => {
    const hub = new Hub();
    hub.stamp("@ann:example.org", EV.ledger, { v: 1, ts: T0 - 5000, name: "Ann", days: [["2026-12-26", 1, 3], ["2026-12-25", 1, 5]], recent: [] }, "@ann:example.org");
    hub.queue = [];
    const store = kv();
    const room = new FakeRoom(hub, "@ben:example.org", "Ben");
    const b = new Store(room, new Clock(), { kv: store });
    await b.load();
    expect(b.view.crew.streak).toBe(2);
    expect(b.name("@ann:example.org")).toBe("Ann");
    hub.stamp("@ann:example.org", EV.guess, { v: 1, day: DAY, word: misses()[0]! });
    hub.deliver();
    await flush();
    await vi.advanceTimersByTimeAsync(2000);
    // a reload with no readable timeline still knows today's guess from the cache
    hub.hideTimelineFrom.add(room);
    const again = new Store(room, new Clock(), { kv: store });
    await again.load();
    expect(again.board.counted).toHaveLength(1);
  });

  it("drops ledgers written into someone else's state key", async () => {
    const hub = new Hub();
    hub.stamp("@eve:example.org", EV.ledger, { v: 1, ts: T0, days: [["2026-12-26", 1, 1]], recent: [] }, "@ann:example.org");
    hub.queue = [];
    const b = await client(hub, "@ben:example.org", "Ben");
    expect(b.store.ledgers.size).toBe(0);
  });
});

describe("Store: own ledger", () => {
  it("writes its own ledger as state once a day has finished, and not again when nothing changed", async () => {
    const hub = new Hub();
    const a = await client(hub, "@ann:example.org", "Ann");
    await a.store.feed(secret());
    hub.deliver();
    await flush();
    await vi.advanceTimersByTimeAsync(40_000);
    const writes = a.room.sent.filter((s) => s.type === EV.ledger);
    expect(writes).toHaveLength(1);
    expect(writes[0]!.state_key).toBe("@ann:example.org");
    expect(writes[0]!.content.days).toEqual([[DAY, 1, 1]]);
    expect(await a.store.writeLedger()).toBe(false);
  });

  it("falls back to the timeline when the room does not let members write state", async () => {
    const hub = new Hub();
    hub.forbidState.add("@ann:example.org");
    const a = await client(hub, "@ann:example.org", "Ann");
    await a.store.feed(secret());
    hub.deliver();
    await flush();
    await vi.advanceTimersByTimeAsync(40_000);
    const ledgers = hub.log.filter((e) => e.type === EV.ledger);
    expect(ledgers).toHaveLength(1);
    expect(ledgers[0]!.state_key).toBeUndefined();
  });

  it("uses the power levels to skip the state attempt up front", async () => {
    const hub = new Hub();
    hub.stamp("@admin:example.org", "m.room.power_levels", { users: { "@admin:example.org": 100 }, state_default: 50, events: {} }, "");
    hub.queue = [];
    const a = await client(hub, "@ann:example.org", "Ann");
    expect(a.store.canConfigure()).toBe(false);
    await a.store.feed(secret());
    hub.deliver();
    await flush();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(a.room.sent.filter((s) => s.type === EV.ledger).map((s) => s.state_key)).toEqual([undefined]);
  });
});

describe("Store: config", () => {
  it("sends a config that starts tomorrow and never re-words today", async () => {
    const hub = new Hub();
    const a = await client(hub, "@ann:example.org", "Ann");
    const before = a.store.board.secret;
    expect(await a.store.setConfig("de", "Europe/Berlin")).toBe(true);
    hub.deliver();
    await flush();
    expect(a.store.board.lang).toBe("en");
    expect(a.store.board.secret).toBe(before);
    expect(a.store.upcomingConfig()).toEqual({ since: "2026-12-28", lang: "de", tz: "Europe/Berlin" });
    vi.setSystemTime(Date.parse("2026-12-28T00:30:00Z")); // day 27 still ran on UTC, so it ends at UTC midnight
    a.store.tick();
    expect(a.store.today).toBe("2026-12-28");
    expect(a.store.lang()).toBe("de");
  });
});

describe("Store: first room setup", () => {
  it("lets a room that was never set up switch today while nobody has fed Polly", async () => {
    const hub = new Hub();
    const a = await client(hub, "@ann:example.org", "Ann");
    expect(a.store.unconfigured()).toBe(true);
    expect(a.store.canSetUpToday("Europe/Berlin")).toBe(true);
    expect(await a.store.setConfig("de", "Europe/Berlin", true)).toBe(true);
    hub.deliver();
    await flush();
    expect(a.store.today).toBe(DAY);
    expect(a.store.lang()).toBe("de");
    expect(a.store.unconfigured()).toBe(false);
    expect(a.store.canSetUpToday("Europe/Berlin")).toBe(false);
  });

  it("keeps the normal 'from tomorrow' rule once a guess counts today", async () => {
    const hub = new Hub();
    const a = await client(hub, "@ann:example.org", "Ann");
    await a.store.feed(misses()[0]!);
    hub.deliver();
    await flush();
    expect(a.store.canSetUpToday("Europe/Berlin")).toBe(false);
    await a.store.setConfig("de", "Europe/Berlin", true);
    hub.deliver();
    await flush();
    expect(a.store.lang()).toBe("en");
    expect(a.store.upcomingConfig()?.since).toBe("2026-12-28");
  });
});

describe("Store: practice memory", () => {
  it("remembers practice words across a reload, newest last, without doubles, capped", async () => {
    const hub = new Hub();
    const store1 = kv();
    const a = new Store(new FakeRoom(hub, "@ann:example.org", "Ann"), new Clock(), { kv: store1 });
    expect(a.practised()).toEqual([]);
    a.rememberPractice("CRANE"); a.rememberPractice("PLANT"); a.rememberPractice("CRANE");
    expect(a.practised()).toEqual(["PLANT", "CRANE"]);
    const again = new Store(new FakeRoom(hub, "@ann:example.org", "Ann"), new Clock(), { kv: store1 });
    expect(again.practised()).toEqual(["PLANT", "CRANE"]);
    for (let i = 0; i < 80; i++) again.rememberPractice(`W${i}`);
    expect(again.practised()).toHaveLength(PRACTICE_MEMORY);
    expect(again.practised().at(-1)).toBe("W79");
  });
});

describe("Store: medals and progress", () => {
  it("reports earned medals once with the localised name, swallows the refusal and keeps stars in 0..3", async () => {
    const hub = new Hub();
    const room = new FakeRoom(hub, "@ann:example.org", "Ann");
    const store = new Store(room, new Clock(), { kv: kv(), lang: () => "de" });
    const events: StoreEvent[] = [];
    store.on((e) => events.push(e));
    await store.load();
    await store.feed(secret());
    hub.deliver();
    await flush();
    const medals = room.marcadeCalls.filter(([a]) => a === "io.marcade.medal").map(([, d]) => d as { id: string; name: string });
    expect(medals.map((m) => m.id).sort()).toEqual(["early_bird", "first_cracker", "polly_said_it"]);
    expect(medals.find((m) => m.id === "first_cracker")!.name).toBe("Erster Keks");
    expect(kinds(events, "medal")).toHaveLength(1);
    const progress = room.marcadeCalls.filter(([a]) => a === "io.marcade.progress").map(([, d]) => d);
    expect(progress).toEqual([{ stars: 3, level: 1 }]);
    // a second fold does not repeat anything
    store.recompute();
    expect(room.marcadeCalls.filter(([a]) => a === "io.marcade.medal")).toHaveLength(3);
  });
});

describe("Store: state history from the host (several events per key, any order)", () => {
  const ANN = "@ann:example.org", BEN = "@ben:example.org", CY = "@cy:example.org", DOT = "@dot:example.org";
  const member = (hub: Hub, uid: string, membership: string, by = uid) => {
    vi.advanceTimersByTime(1000);
    return hub.stamp(by, "m.room.member", { membership, displayname: uid.slice(1, 4) }, uid);
  };
  /** Ann created the room and invited three people who then joined (the host keeps the invites in its answer). */
  function busyRoom() {
    const hub = new Hub();
    hub.stateHistory = true;
    member(hub, ANN, "join");
    for (const u of [BEN, CY, DOT]) member(hub, u, "invite", ANN);
    for (const u of [BEN, CY, DOT]) member(hub, u, "join");
    hub.queue = [];
    return hub;
  }

  it("keeps the join when the host returns the older invite after it: everybody is a member, passes reach them", async () => {
    const hub = busyRoom();
    const a = await client(hub, ANN, "Ann");
    expect([...a.store.members].sort()).toEqual([ANN, BEN, CY, DOT]);
    expect(a.store.passTargets().sort()).toEqual([BEN, CY, DOT]);
  });

  it("is not alone in a busy room: the guess carries no alone flag and the daily limit of 2 applies", async () => {
    const hub = busyRoom();
    const a = await client(hub, ANN, "Ann");
    expect(a.store.alone()).toBe(false);
    expect(a.store.myCrackers()).toBe(2);
    const ws = misses();
    for (const w of ws.slice(0, 2)) { await a.store.feed(w); hub.deliver(); await flush(); }
    expect(await a.store.feed(ws[2]!)).toEqual({ ok: false, reason: "no-crackers" });
    const sent = a.room.sent.filter((s) => s.type === EV.guess).map((s) => s.content as { alone?: boolean });
    expect(sent).toHaveLength(2);
    expect(sent.some((c) => c.alone)).toBe(false);
  });

  it("ignores a stale membership pushed live after a newer one, and still honours a real leave", async () => {
    const hub = busyRoom();
    const a = await client(hub, ANN, "Ann");
    const oldInvite = hub.log.find((e) => e.type === "m.room.member" && e.state_key === BEN && e.content.membership === "invite")!;
    a.room.push(oldInvite);
    expect(a.store.members.has(BEN)).toBe(true);
    member(hub, BEN, "leave");
    hub.deliver(); await flush();
    expect(a.store.members.has(BEN)).toBe(false);
  });

  it("is not alone when somebody else fed today, even if the member list only shows me", async () => {
    const hub = new Hub();
    member(hub, ANN, "join");
    hub.queue = [];
    const a = await client(hub, ANN, "Ann");
    expect(a.store.alone()).toBe(true);
    const b = new FakeRoom(hub, BEN, "Ben"); // Ben's join is unknown to Ann (missed), but his guess arrives
    await b.send(EV.guess, { v: 1, day: DAY, word: misses()[0]! });
    hub.deliver([a.room]); await flush();
    expect(a.store.alone()).toBe(false);
    expect(a.store.myCrackers()).toBe(2);
  });

  it("uses the newest power levels, not the room's original ones", async () => {
    const hub = new Hub();
    hub.stateHistory = true;
    hub.stamp("@admin:example.org", "m.room.power_levels", { users: { "@admin:example.org": 100 }, state_default: 50, events: {} }, "");
    vi.advanceTimersByTime(5000);
    hub.stamp("@admin:example.org", "m.room.power_levels", { users: { "@admin:example.org": 100 }, state_default: 50, events: { [EV.config]: 0, [EV.ledger]: 0 } }, "");
    hub.queue = [];
    const a = await client(hub, ANN, "Ann");
    expect(a.store.canConfigure()).toBe(true);
    await a.store.feed(secret());
    hub.deliver(); await flush();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(a.room.sent.filter((s) => s.type === EV.ledger).map((s) => s.state_key)).toEqual([ANN]);
  });

  it("gives room version 12 creators and additional_creators the top level, though power_levels does not list them", async () => {
    const hub = new Hub();
    hub.stamp(ANN, "m.room.create", { room_version: "12", additional_creators: [BEN] }, "");
    hub.stamp(ANN, "m.room.power_levels", { users: {}, users_default: 0, state_default: 50, events: {} }, "");
    hub.queue = [];
    const a = await client(hub, ANN, "Ann");
    const b = await client(hub, BEN, "Ben");
    const c = await client(hub, CY, "Cy");
    expect(a.store.canConfigure()).toBe(true);
    expect(b.store.canConfigure()).toBe(true);
    expect(c.store.canConfigure()).toBe(false);
  });

  it("keeps older room versions on power_levels alone (the creator is listed there)", async () => {
    const hub = new Hub();
    hub.stamp(ANN, "m.room.create", { room_version: "11", creator: ANN }, "");
    hub.stamp(ANN, "m.room.power_levels", { users: {}, users_default: 0, state_default: 50, events: {} }, "");
    hub.queue = [];
    const a = await client(hub, ANN, "Ann");
    expect(a.store.canConfigure()).toBe(false);
  });
});

describe("Store: catch-up is asked again while history is missing", () => {
  const ANN = "@ann:example.org", CLEO = "@cleo:example.org";
  const join = (hub: Hub, uid: string) => hub.stamp(uid, "m.room.member", { membership: "join" }, uid);

  it("re-sends the hello with a growing wait when the first one goes unanswered, and stops once a digest arrives", async () => {
    const hub = new Hub();
    join(hub, ANN);
    const a = await client(hub, ANN, "Ann");
    const ws = misses();
    await a.store.feed(ws[0]!);
    hub.deliver(); await flush();
    join(hub, CLEO);
    hub.deliver(); await flush();
    // Cleo is new on an encrypted room: she cannot read the old timeline, and her first hello is lost
    const room = new FakeRoom(hub, CLEO, "Cleo");
    hub.hideTimelineFrom.add(room);
    const c = new Store(room, new Clock(), { kv: kv(), random: () => 0 });
    await c.load();
    const hellos = () => room.sent.filter((s) => s.type === EV.hello).length;
    expect(hellos()).toBe(1);
    hub.queue = []; // nobody could read it
    const tickFor = async (ms: number) => { for (let t = 0; t < ms; t += 1000) { await vi.advanceTimersByTimeAsync(1000); c.tick(); } };
    await tickFor(19_000);
    expect(hellos()).toBe(1);
    await tickFor(2000);
    expect(hellos()).toBe(2); // after 20 s
    hub.queue = [];
    await tickFor(30_000);
    expect(hellos()).toBe(2); // the next wait is 40 s
    await tickFor(12_000);
    expect(hellos()).toBe(3);
    hub.deliver(); await flush(); // this one reaches Ann
    await vi.advanceTimersByTimeAsync(3000);
    hub.deliver(); await flush();
    expect(c.board.counted.map((g) => g.word)).toEqual([ws[0]]);
    await tickFor(15 * 60_000);
    expect(hellos()).toBe(3);
  });

  it("does not keep asking in a room where nobody else is a member", async () => {
    const hub = new Hub();
    join(hub, CLEO);
    hub.queue = [];
    const room = new FakeRoom(hub, CLEO, "Cleo");
    const c = new Store(room, new Clock(), { kv: kv(), random: () => 0 });
    await c.load();
    for (let t = 0; t < 600; t++) { await vi.advanceTimersByTimeAsync(1000); c.tick(); }
    expect(room.sent.filter((s) => s.type === EV.hello).length).toBe(1);
  });
});
