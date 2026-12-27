import { describe, expect, it } from "vitest";
import { addDays, dayDiff, dayKey, eveningStart, isDay, isEvening, isValidTz, localHour, nextMidnight } from "../src";
import { at } from "./helpers";

describe("dayKey", () => {
  it("uses the room time zone, not UTC", () => {
    const ts = Date.UTC(2026, 11, 27, 23, 30); // 00:30 in Berlin on the 28th
    expect(dayKey(ts, "UTC")).toBe("2026-12-27");
    expect(dayKey(ts, "Europe/Berlin")).toBe("2026-12-28");
    expect(dayKey(ts, "America/New_York")).toBe("2026-12-27");
  });
  it("handles the spring DST change in Berlin (23 h day)", () => {
    expect(dayKey(at("2026-03-29T01:59"), "Europe/Berlin")).toBe("2026-03-29");
    expect(localHour(at("2026-03-29T03:00"), "Europe/Berlin")).toBe(3);
    expect(at("2026-03-29T03:00") - at("2026-03-29T01:59")).toBe(60_000);
    expect(nextMidnight(at("2026-03-29T12:00"), "Europe/Berlin") - at("2026-03-29T00:00")).toBe(23 * 3_600_000);
  });
  it("handles the autumn DST change in Berlin (25 h day)", () => {
    expect(nextMidnight(at("2026-10-25T12:00"), "Europe/Berlin") - at("2026-10-25T00:00")).toBe(25 * 3_600_000);
    expect(dayKey(at("2026-10-25T23:59"), "Europe/Berlin")).toBe("2026-10-25");
  });
  it("evening starts at 18:00 local on DST days too", () => {
    for (const d of ["2026-03-29", "2026-10-25", "2026-12-27"]) {
      expect(isEvening(at(`${d}T17:59:59.999`), "Europe/Berlin")).toBe(false);
      expect(isEvening(at(`${d}T18:00:00.000`), "Europe/Berlin")).toBe(true);
      expect(eveningStart(at(`${d}T09:00`), "Europe/Berlin")).toBeLessThanOrEqual(at(`${d}T18:00`));
      expect(eveningStart(at(`${d}T09:00`), "Europe/Berlin")).toBeGreaterThan(at(`${d}T17:59:58`));
    }
  });
});

describe("day keys", () => {
  it("validates real dates only", () => {
    expect(isDay("2026-12-27")).toBe(true);
    expect(isDay("2026-02-30")).toBe(false);
    expect(isDay("2026-1-1")).toBe(false);
    expect(isDay(20261227)).toBe(false);
  });
  it("adds days across months, years and leap days", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(dayDiff("2026-01-01", "2027-01-01")).toBe(365);
  });
  it("validates time zones", () => {
    expect(isValidTz("Europe/Berlin")).toBe(true);
    expect(isValidTz("Mars/Olympus")).toBe(false);
    expect(isValidTz("x".repeat(41))).toBe(false);
    expect(isValidTz(5)).toBe(false);
  });
});
