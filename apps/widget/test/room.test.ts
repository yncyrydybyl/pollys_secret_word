import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { capabilitiesFor, EV, FORBIDDEN, NS, STATE_TYPES, TIMELINE_TYPES } from "../src/net/caps";
import { Clock, nextAnchor, parseAnchor, parseClockParams } from "../src/net/clock";
import { MarcadeReporter } from "../src/net/marcade";
import { latestState, userOf, LOCAL_LOG, LOCAL_MAX, LocalRoom, localChannelName, localLogKey, localMxid, toEv, type RoomEvent } from "../src/net/room";
import { canSendState, creatorsOf, creatorsPrivileged, userLevel } from "../src/net/power";
import { kv } from "./hub";

/** Two BroadcastChannel ends wired to each other (each tab hears the others, never itself). */
function channels(n: number) {
  const ends = Array.from({ length: n }, () => ({ onmessage: null as ((m: MessageEvent) => void) | null, postMessage(_: unknown) {} }));
  ends.forEach((end, i) => {
    end.postMessage = (data: unknown) => ends.forEach((o, j) => j !== i && o.onmessage?.({ data } as MessageEvent));
  });
  return ends as unknown as BroadcastChannel[];
}

describe("capabilities", () => {
  it("asks for every game type, state for config + ledger, read-only member and power levels", () => {
    const caps = capabilitiesFor("io.element.android.x");
    expect(caps[0]).toBe("io.element.requires_client");
    for (const t of STATE_TYPES) {
      expect(caps).toContain(`org.matrix.msc2762.send.state_event:${t}`);
      expect(caps).toContain(`org.matrix.msc2762.receive.state_event:${t}`);
    }
    for (const t of TIMELINE_TYPES) {
      expect(caps).toContain(`org.matrix.msc2762.send.event:${t}`);
      expect(caps).toContain(`org.matrix.msc2762.receive.event:${t}`);
    }
    expect(caps).toContain("org.matrix.msc2762.receive.state_event:m.room.member");
    expect(caps).toContain("org.matrix.msc2762.receive.state_event:m.room.power_levels#");
    expect(caps).toContain("org.matrix.msc2762.receive.state_event:m.room.create#");
    expect(caps.some((c) => c.includes("send.state_event:m.room.power_levels"))).toBe(false);
    expect(caps.some((c) => c.includes("widgets.layout"))).toBe(false);
    expect(new Set(caps).size).toBe(caps.length);
  });

  it("adds the layout state only in Element Web/Desktop or an unknown client", () => {
    for (const id of ["io.element.web", ""]) expect(capabilitiesFor(id)).toContain("org.matrix.msc2762.send.state_event:io.element.widgets.layout#");
    expect(capabilitiesFor("io.element.marcade").some((c) => c.includes("layout"))).toBe(false);
  });

  it("never asks for chat messages, encrypted events or wildcards", () => {
    for (const c of capabilitiesFor("")) for (const f of FORBIDDEN) expect(c.endsWith(`:${f}`) || c.includes(`:${f}#`)).toBe(false);
  });

  it("keeps one namespace and documents every capability in CAPABILITIES.md", () => {
    for (const t of Object.values(EV)) expect(t.startsWith(`${NS}.`)).toBe(true);
    const doc = readFileSync(new URL("../CAPABILITIES.md", import.meta.url), "utf8");
    for (const c of capabilitiesFor("")) {
      expect(doc.includes(`\n${c}\n`), `CAPABILITIES.md lists ${c}`).toBe(true);
    }
  });
});

describe("LocalRoom", () => {
  it("shares one log between tabs, delivers the own echo asynchronously and live events to other tabs", async () => {
    vi.useFakeTimers();
    const store = kv();
    const [c1, c2] = channels(2);
    let now = Date.parse("2026-12-27T10:00:00Z");
    const a = new LocalRoom(new URLSearchParams("mode=local&name=Ann"), () => now, store, c1);
    const b = new LocalRoom(new URLSearchParams("mode=local&name=Ben"), () => now, store, c2);
    expect(a.me).toBe("@ann:local");
    const gotA: RoomEvent[] = [], gotB: RoomEvent[] = [];
    a.onEvent((e) => gotA.push(e));
    b.onEvent((e) => gotB.push(e));
    now += 5000;
    const { event_id } = await a.send(EV.guess, { v: 1, day: "2026-12-27", word: "CLOUD" });
    expect(event_id).toMatch(/^\$local-/);
    expect(gotB.map((e) => e.event_id)).toEqual([event_id]);
    expect(gotB[0]!.ts).toBe(now);
    expect(gotA).toHaveLength(0); // echo not yet
    await vi.advanceTimersByTimeAsync(50);
    expect(gotA.map((e) => e.event_id)).toEqual([event_id]);
    expect(b.names.get("@ann:local")).toBe("Ann");
    expect((await b.readTimeline(EV.guess, 10)).map((e) => e.event_id)).toEqual([event_id]);
    vi.useRealTimers();
  });

  it("reads the latest state per key and announces itself as a member", async () => {
    const store = kv();
    const [c1, c2] = channels(2);
    const a = new LocalRoom(new URLSearchParams("name=Ann"), () => 1, store, c1);
    const b = new LocalRoom(new URLSearchParams("name=Ben"), () => 2, store, c2);
    await a.sendState(EV.ledger, a.me, { v: 1, n: 1 });
    await a.sendState(EV.ledger, a.me, { v: 1, n: 2 });
    await b.sendState(EV.ledger, b.me, { v: 1, n: 9 });
    const ledgers = await b.readState(EV.ledger);
    expect(ledgers.map((e) => e.content.n).sort()).toEqual([2, 9]);
    expect((await b.readState(EV.ledger, a.me)).map((e) => e.content.n)).toEqual([2]);
    const members = await a.readState("m.room.member");
    expect(members.map((e) => e.state_key).sort()).toEqual(["@ann:local", "@ben:local"]);
    expect(await a.readTimeline("m.room.member", 10)).toEqual([]);
  });

  it("keeps only the last 1500 events and survives a broken log", async () => {
    const store = kv();
    store.setItem(LOCAL_LOG, "{not json");
    const a = new LocalRoom(new URLSearchParams("name=Ann"), () => 1, store, null);
    for (let i = 0; i < LOCAL_MAX + 20; i++) await a.send(EV.perch, { v: 1, day: "2026-12-27" });
    expect(JSON.parse(store.getItem(LOCAL_LOG)!)).toHaveLength(LOCAL_MAX);
  });

  it("makes stable local ids and separate rooms per &room=", () => {
    expect(localMxid("Mia B.")).toBe("@mia-b:local");
    expect(localMxid("!!!")).toBe("@guest:local");
    const r = new LocalRoom(new URLSearchParams("name=A&room=family"), () => 1, kv(), null);
    expect(r.roomId).toBe("!family:local");
  });

  it("keeps the event logs of different &room= rooms apart", async () => {
    const store = kv();
    const a = new LocalRoom(new URLSearchParams("name=Ann&room=one"), () => 1, store, null);
    const b = new LocalRoom(new URLSearchParams("name=Ben&room=two"), () => 2, store, null);
    const c = new LocalRoom(new URLSearchParams("name=Cat"), () => 3, store, null);
    await a.send(EV.perch, { v: 1, day: "2026-12-27" });
    expect(await a.readTimeline(EV.perch, 10)).toHaveLength(1);
    expect(await b.readTimeline(EV.perch, 10)).toEqual([]);
    expect(await c.readTimeline(EV.perch, 10)).toEqual([]);
    expect((await b.readState("m.room.member")).map((e) => e.state_key)).toEqual(["@ben:local"]);
    expect(localLogKey(c.roomId)).toBe(LOCAL_LOG);
    expect(localChannelName(a.roomId)).not.toBe(localChannelName(b.roomId));
  });

  it("normalises raw Matrix events and rejects junk", () => {
    expect(toEv({ type: "x", sender: "@a:b", content: [1], origin_server_ts: 5, event_id: "$1" })).toEqual({ type: "x", sender: "@a:b", content: {}, event_id: "$1", ts: 5, state_key: undefined });
    expect(toEv({ type: 3, sender: "@a:b" })).toBeNull();
  });
});

describe("Clock", () => {
  it("keeps the shared fake clock running when a page reloads with the same &clock", () => {
    const q = new URLSearchParams("clock=2026-12-27T17:59:50Z&speed=60");
    const first = nextAnchor(parseClockParams(q, 1000), null);
    expect(first).toMatchObject({ at: 1000, speed: 60 });
    // reload 5 s later with the same URL: nothing is written, the running anchor stays
    expect(nextAnchor(parseClockParams(q, 6000), JSON.parse(JSON.stringify(first)))).toBeUndefined();
    // a different start or speed starts a new anchor
    const other = nextAnchor(parseClockParams(new URLSearchParams("clock=2026-12-27T23:59:00Z&speed=60"), 7000), first);
    expect(other).toMatchObject({ at: 7000 });
    expect(nextAnchor(parseClockParams(new URLSearchParams("clock=2026-12-27T17:59:50Z&speed=10"), 8000), first)).toMatchObject({ speed: 10, at: 8000 });
    // old anchors without src are replaced once; no params and &clock=off behave as before
    expect(nextAnchor(parseClockParams(q, 9000), { start: 1, at: 1, speed: 1 })).toMatchObject({ at: 9000 });
    expect(nextAnchor(null, first)).toBeUndefined();
    expect(nextAnchor("off", first)).toBeNull();
  });

  it("learns the server skew from arriving events (largest lower bound wins)", () => {
    let real = 1_000_000;
    const c = new Clock(() => real);
    expect(c.now()).toBe(real);
    c.observe(real + 4000 - 900); // server 4 s ahead, 0.9 s delivery
    c.observe(real + 4000 - 200);
    c.observe(real + 4000 - 2500);
    expect(c.offset).toBe(3800);
    real += 1000;
    expect(c.now()).toBe(real + 3800);
    c.observe(real + 5 * 86_400_000); // absurd: ignored
    expect(c.offset).toBe(3800);
  });

  it("runs a shared fake clock for local tests", () => {
    const p = parseClockParams(new URLSearchParams("clock=2026-12-27T17:59:50Z&speed=60"), 500);
    expect(p).toEqual({ start: Date.parse("2026-12-27T17:59:50Z"), at: 500, speed: 60 });
    let real = 500;
    const c = new Clock(() => real, p as never);
    real += 1000;
    expect(new Date(c.now()).toISOString()).toBe("2026-12-27T18:00:50.000Z");
    c.observe(1);
    expect(parseClockParams(new URLSearchParams("clock=off"), 0)).toBe("off");
    expect(parseClockParams(new URLSearchParams("clock=yesterday"), 0)).toBeNull();
    expect(parseAnchor({ start: 1, at: 2, speed: -1 })).toBeNull();
  });
});

describe("Marcade reporter", () => {
  it("reports each medal once with an icon and the localised name, and ignores a refusing host", async () => {
    const marcade = vi.fn().mockRejectedValue(new Error("unknown action"));
    const r = new MarcadeReporter({ marcade });
    expect(r.medal("sulk_buster", "de")).toBe(true);
    expect(r.medal("sulk_buster", "de")).toBe(false);
    expect(marcade).toHaveBeenCalledTimes(1);
    expect(marcade.mock.calls[0]).toEqual(["io.marcade.medal", { id: "sulk_buster", name: "Schmollbrecher", icon: "💛" }]);
    await Promise.resolve();
  });

  it("clamps progress to stars 0..3 and sends only changes", () => {
    const marcade = vi.fn().mockResolvedValue({});
    const r = new MarcadeReporter({ marcade });
    expect(r.progress(7, 12)).toBe(true);
    expect(r.progress(3, 12)).toBe(false);
    expect(r.progress(-2, 13)).toBe(true);
    expect(marcade.mock.calls.map((c) => c[1])).toEqual([{ stars: 3, level: 12 }, { stars: 0, level: 13 }]);
  });

  it("does nothing without a Marcade host", () => {
    const r = new MarcadeReporter({});
    expect(r.medal("bookworm", "en")).toBe(false);
    expect(r.progress(1, 1)).toBe(false);
  });
});

describe("latestState: one event per (type, state_key), the newest by origin_server_ts", () => {
  const m = (key: string, membership: string, ts: number, type = "m.room.member"): RoomEvent =>
    ({ type, sender: key, content: { membership }, event_id: `$${key}${ts}`, ts, state_key: key });
  it("keeps the join over an older invite whatever the order the host returns them in", () => {
    const newestFirst = [m("@b:x", "join", 20), m("@b:x", "invite", 10), m("@a:x", "join", 1)];
    for (const list of [newestFirst, [...newestFirst].reverse()]) {
      const out = latestState(list);
      expect(out).toHaveLength(2);
      expect(out.find((e) => e.state_key === "@b:x")!.content.membership).toBe("join");
    }
  });
  it("keeps different types apart and drops timeline events", () => {
    const pl = (ts: number) => m("", "x", ts, "m.room.power_levels");
    const out = latestState([pl(5), pl(9), pl(1), { ...m("@a:x", "join", 3), state_key: undefined }]);
    expect(out.map((e) => e.ts)).toEqual([9]);
  });
});

describe("power: room version 12 creators", () => {
  const pl = { users: { "@mod:x": 50 }, users_default: 0, state_default: 50, events: {} };
  it("gives the sender of m.room.create and additional_creators the top level in v12 only", () => {
    const v12 = creatorsOf({ sender: "@alice:x", content: { room_version: "12", additional_creators: ["@bob:x", 7] } });
    expect([...v12].sort()).toEqual(["@alice:x", "@bob:x"]);
    expect(userLevel(pl, "@alice:x", v12)).toBe(Infinity);
    expect(canSendState(pl, "@bob:x", "io.pollys_secret_word.config", v12)).toBe(true);
    expect(canSendState(null, "@alice:x", "io.pollys_secret_word.config", v12)).toBe(true);
    expect(canSendState(pl, "@carol:x", "io.pollys_secret_word.config", v12)).toBe(false);
    expect(canSendState(pl, "@mod:x", "io.pollys_secret_word.config", v12)).toBe(true);
    const v11 = creatorsOf({ sender: "@alice:x", content: { room_version: "11", creator: "@alice:x" } });
    expect(v11.size).toBe(0);
    expect(canSendState(pl, "@alice:x", "io.pollys_secret_word.config", v11)).toBe(false);
  });
  it("knows which room versions privilege creators", () => {
    expect(["12", "13", "org.matrix.hydra.11"].map(creatorsPrivileged)).toEqual([true, true, true]);
    expect(["1", "10", "11", undefined, 12].map(creatorsPrivileged)).toEqual([false, false, false, false, false]);
  });
});

describe("userOf: own id and name from the widget URL", () => {
  it("reads userId/displayName, and the raw matrix_* template names when the host used its own template", () => {
    expect(userOf(new URLSearchParams("userId=@a:x&displayName=Ann"))).toEqual({ me: "@a:x", name: "Ann" });
    expect(userOf(new URLSearchParams("matrix_user_id=@a:x&matrix_display_name=Ann"))).toEqual({ me: "@a:x", name: "Ann" });
    expect(userOf(new URLSearchParams("matrix_user_id=@a:x"))).toEqual({ me: "@a:x", name: "@a:x" });
  });
});
