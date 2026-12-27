/*
 * Calendar helpers. A day key is "YYYY-MM-DD" in the room time zone. Intl is deterministic for a
 * given (timestamp, zone) and is not wall-clock access: the sim never reads the client clock.
 */

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const EVENING_HOUR = 18;
const MS_DAY = 86_400_000;

const fmtCache = new Map<string, Intl.DateTimeFormat>();

function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

/** True for an IANA zone name the runtime knows (and a sane string). */
export function isValidTz(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length < 1 || tz.length > 40 || !/^[A-Za-z0-9_+\-/]+$/.test(tz)) return false;
  try {
    fmt(tz);
    return true;
  } catch {
    return false;
  }
}

interface Parts {
  day: string;
  hour: number;
  minute: number;
}

function parts(ts: number, tz: string): Parts {
  const p: Record<string, string> = {};
  for (const x of fmt(tz).formatToParts(ts)) p[x.type] = x.value;
  const hour = Number(p.hour) % 24;
  return { day: `${p.year}-${p.month}-${p.day}`, hour, minute: Number(p.minute) };
}

/** Calendar day of a server timestamp in the room time zone. */
export function dayKey(ts: number, tz: string): string {
  return parts(ts, tz).day;
}

/** Local hour 0..23 of a server timestamp in the room time zone. */
export function localHour(ts: number, tz: string): number {
  return parts(ts, tz).hour;
}

/** Minutes since local midnight (for "the bowl opens in 3 h 12 min"). */
export function localMinutes(ts: number, tz: string): number {
  const p = parts(ts, tz);
  return p.hour * 60 + p.minute;
}

export function isEvening(ts: number, tz: string): boolean {
  return localHour(ts, tz) >= EVENING_HOUR;
}

/** True for a real calendar date in key form. */
export function isDay(s: unknown): s is string {
  if (typeof s !== "string" || !DAY_RE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d && y >= 2000 && y <= 2999;
}

function dayToUtc(day: string): number {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

export function addDays(day: string, n: number): string {
  return new Date(dayToUtc(day) + n * MS_DAY).toISOString().slice(0, 10);
}

/** Whole days from a to b (b - a). */
export function dayDiff(a: string, b: string): number {
  return Math.round((dayToUtc(b) - dayToUtc(a)) / MS_DAY);
}

/**
 * Server timestamp of the next local midnight after `ts` (for the "new word in X h" timer).
 * Found by a short search, so it is right across DST changes.
 */
export function nextMidnight(ts: number, tz: string): number {
  const today = dayKey(ts, tz);
  let lo = ts, hi = ts + 27 * 3_600_000;
  while (dayKey(hi, tz) === today) hi += 3_600_000;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (dayKey(mid, tz) === today) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** Server timestamp of 18:00 local on the day of `ts` (or `ts` itself if it is already evening). */
export function eveningStart(ts: number, tz: string): number {
  if (isEvening(ts, tz)) return ts;
  const today = dayKey(ts, tz);
  let lo = ts, hi = nextMidnight(ts, tz);
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (isEvening(mid, tz) || dayKey(mid, tz) !== today) hi = mid;
    else lo = mid;
  }
  return hi;
}
