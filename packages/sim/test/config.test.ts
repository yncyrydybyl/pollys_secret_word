import { describe, expect, it } from "vitest";
import { configForDay, DEFAULT_ENTRY, makeConfig, parseConfig, startsToday, todayKey } from "../src";
import { at } from "./helpers";

describe("config", () => {
  it("defaults to en/UTC without a valid config", () => {
    expect(parseConfig(null, 1)).toEqual([]);
    expect(parseConfig({ v: 1, lang: "fr", tz: "UTC", since: "2026-12-28" }, 1)).toEqual([]);
    expect(parseConfig({ v: 1, lang: "de", tz: "Nowhere/Land", since: "2026-12-28" }, 1)).toEqual([]);
    expect(configForDay([], "2026-12-27")).toEqual(DEFAULT_ENTRY);
  });
  it("starts the next day when `since` is not in the future (never re-words today)", () => {
    const ts = at("2026-12-27T10:00");
    const e = parseConfig({ v: 1, lang: "de", tz: "Europe/Berlin", since: "2026-12-01" }, ts);
    expect(e).toEqual([{ since: "2026-12-28", lang: "de", tz: "Europe/Berlin" }]);
    expect(configForDay(e, "2026-12-27")).toEqual(DEFAULT_ENTRY);
    expect(configForDay(e, "2026-12-28").lang).toBe("de");
  });
  it("respects a since further ahead", () => {
    const e = parseConfig({ v: 1, lang: "de", tz: "Europe/Berlin", since: "2027-01-05" }, at("2026-12-27T10:00"));
    expect(e[0]!.since).toBe("2027-01-05");
  });
  it("is safe in every zone involved: late evening in New York is already tomorrow in Berlin", () => {
    const ts = at("2026-12-27T20:00", "America/New_York"); // 02:00 on the 28th in Berlin
    const e = parseConfig({ v: 1, lang: "en", tz: "America/New_York", since: "2026-12-28", prev: [["2026-01-01", "de", "Europe/Berlin"]] }, ts);
    expect(e.at(-1)!.since).toBe("2026-12-29");
    expect(configForDay(e, "2026-12-28")).toEqual({ since: "2026-01-01", lang: "de", tz: "Europe/Berlin" });
  });
  it("keeps the history from prev (capped, sorted, older than since)", () => {
    const prev = [["2026-05-01", "en", "UTC"], ["2026-02-01", "de", "Europe/Berlin"], ["2030-01-01", "de", "UTC"], ["bad", "en", "UTC"]];
    const e = parseConfig({ v: 1, lang: "en", tz: "Europe/Berlin", since: "2026-12-28", prev }, at("2026-12-27T10:00"));
    expect(e.map((x) => x.since)).toEqual(["2026-02-01", "2026-05-01", "2026-12-28"]);
    expect(configForDay(e, "2026-03-03").lang).toBe("de");
    expect(configForDay(e, "2026-01-15")).toEqual(DEFAULT_ENTRY);
  });
  it("makeConfig builds content that parses back to the next day and keeps history", () => {
    const now = at("2026-12-28T00:30"); // still the 27th in UTC, already the 28th in Berlin
    const first = parseConfig(makeConfig([], "de", "Europe/Berlin", now), now);
    expect(first.at(-1)).toEqual({ since: "2026-12-29", lang: "de", tz: "Europe/Berlin" });
    const later = at("2027-02-01T09:00");
    const c2 = makeConfig(first, "en", "Europe/Berlin", later);
    const second = parseConfig(c2, later);
    expect(second.map((x) => x.lang)).toEqual(["de", "en"]);
    expect(configForDay(second, "2027-02-01").lang).toBe("de");
    expect(configForDay(second, "2027-02-02").lang).toBe("en");
  });
  it("the first setting of a room may start today (so day one is not in the wrong language)", () => {
    const now = at("2026-12-28T10:00");
    const c = makeConfig([], "de", "Europe/Berlin", now, true);
    expect(c).toEqual({ v: 1, lang: "de", tz: "Europe/Berlin", since: "2026-12-28", first: true });
    const e = parseConfig(c, now);
    expect(e).toEqual([{ since: "2026-12-28", lang: "de", tz: "Europe/Berlin" }]);
    expect(configForDay(e, "2026-12-27")).toEqual(DEFAULT_ENTRY);
    expect(todayKey(e, now)).toBe("2026-12-28");
  });
  it("just after midnight in Berlin (still yesterday in UTC) a first setting switches the room to Berlin's new day at once", () => {
    const now = at("2026-12-28T00:30"); // 23:30 on the 27th in UTC
    const c = makeConfig([], "de", "Europe/Berlin", now, true);
    expect(c.since).toBe("2026-12-27");
    expect(todayKey([], now)).toBe("2026-12-27");
    const e = parseConfig(c, now);
    expect(todayKey(e, now)).toBe("2026-12-28");
    expect(configForDay(e, "2026-12-28").lang).toBe("de");
    expect(configForDay(e, "2026-12-26")).toEqual(DEFAULT_ENTRY);
  });
  it("a first setting in a zone behind UTC starts tomorrow like any change (no day without a clear today)", () => {
    const ts = at("2026-12-27T21:00", "America/New_York"); // 02:00 on the 28th in UTC
    expect(startsToday("America/New_York", ts)).toBe(false);
    expect(makeConfig([], "en", "America/New_York", ts, true).first).toBeUndefined();
    const e = parseConfig({ v: 1, lang: "en", tz: "America/New_York", since: "2026-12-27", first: true }, ts);
    expect(e[0]!.since).toBe("2026-12-29");
  });
  it("first is ignored with history, and makeConfig ignores today once the room has a setting", () => {
    const ts = at("2026-12-27T10:00");
    const e = parseConfig({ v: 1, lang: "de", tz: "Europe/Berlin", since: "2026-12-27", first: true, prev: [["2026-01-01", "en", "UTC"]] }, ts);
    expect(e.at(-1)!.since).toBe("2026-12-28");
    const existing = [{ since: "2026-01-01", lang: "en" as const, tz: "UTC" }];
    const c = makeConfig(existing, "de", "Europe/Berlin", ts, true);
    expect(c.first).toBeUndefined();
    expect(c.since).toBe("2026-12-28");
  });
  it("todayKey follows the zone of the day", () => {
    const e = [{ since: "2026-01-01", lang: "en" as const, tz: "Pacific/Kiritimati" }];
    expect(todayKey(e, Date.UTC(2026, 5, 1, 12))).toBe("2026-06-02");
  });
});
