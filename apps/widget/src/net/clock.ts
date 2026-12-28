/*
 * The client's estimate of server time (GAME.md §6.2: rules use origin_server_ts only; the UI clock
 * drives timers, the "pending" look and when a day counts as over).
 *
 * Matrix: Date.now() plus a skew learned from events as they arrive. An event can only arrive after
 * the server stamped it, so `ts - arrival` is a lower bound of the skew; the largest recent bound is
 * the best estimate (the one with the least delivery delay).
 *
 * Local testing: `&clock=2026-12-27T17:59:50Z&speed=60` runs a fake clock. The anchor is kept in
 * localStorage so every local tab shares the same fake time; `&clock=off` removes it. A page load
 * with the same `&clock`/`&speed` as the stored anchor (a reload, a second tab) keeps the running
 * clock instead of winding it back; only a different value starts a new anchor.
 */
export interface ClockAnchor {
  /** Fake time at `at`. */
  start: number;
  /** Real Date.now() when the anchor was set. */
  at: number;
  speed: number;
}

export class Clock {
  private bounds: number[] = [];
  private skew = 0;
  constructor(private real: () => number = () => Date.now(), public anchor: ClockAnchor | null = null) {}

  /** Server time estimate in ms. */
  now(): number {
    const r = this.real();
    if (this.anchor) return Math.round(this.anchor.start + (r - this.anchor.at) * this.anchor.speed);
    return r + this.skew;
  }

  /** Learn from a live event's origin_server_ts (ignored with a fake clock). */
  observe(serverTs: number): void {
    if (this.anchor || !Number.isFinite(serverTs) || serverTs <= 0) return;
    const b = serverTs - this.real();
    // ignore absurd values (cached or replayed events): only skews within a day are believable
    if (Math.abs(b) > 86_400_000) return;
    this.bounds.push(b);
    if (this.bounds.length > 24) this.bounds.shift();
    this.skew = Math.max(...this.bounds);
  }

  /** The current skew estimate (server minus local), for display and tests. */
  get offset(): number {
    return this.anchor ? this.now() - this.real() : this.skew;
  }
}

const ANCHOR_KEY = "polly.local.clock";

/** Parses `&clock=<ISO>&speed=<n>`; null for no / invalid params. */
export function parseClockParams(q: URLSearchParams, realNow: number): ClockAnchor | "off" | null {
  const c = q.get("clock");
  if (!c) return null;
  if (c === "off") return "off";
  const start = Date.parse(c);
  if (!Number.isFinite(start)) return null;
  const sp = Number(q.get("speed") ?? "1");
  const speed = Number.isFinite(sp) && sp > 0 && sp <= 100_000 ? sp : 1;
  return { start, at: realNow, speed };
}

/** The stored form: the anchor plus the URL values it came from (`src`), so a reload can recognise it. */
type StoredAnchor = ClockAnchor & { src?: string };
const srcOf = (a: ClockAnchor) => `${a.start}@${a.speed}`;

/**
 * What to store for this page load: null = remove, undefined = leave as is. The same `&clock` and
 * `&speed` as the stored anchor keep it (no rewind on reload); anything else replaces it.
 */
export function nextAnchor(p: ClockAnchor | "off" | null, stored: unknown): StoredAnchor | null | undefined {
  if (p === "off") return null;
  if (!p) return undefined;
  const s = stored as StoredAnchor | null;
  if (parseAnchor(s) && s?.src === srcOf(p)) return undefined;
  return { ...p, src: srcOf(p) };
}

export function parseAnchor(raw: unknown): ClockAnchor | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  if (typeof a.start !== "number" || typeof a.at !== "number" || typeof a.speed !== "number") return null;
  if (!Number.isFinite(a.start) || !Number.isFinite(a.at) || !(a.speed > 0)) return null;
  return { start: a.start, at: a.at, speed: a.speed };
}

/** The clock for this page: a shared fake clock in local mode, the server estimate otherwise. */
export function makeClock(q: URLSearchParams, local: boolean): Clock {
  const clock = new Clock();
  if (!local) return clock;
  const p = parseClockParams(q, Date.now());
  try {
    let stored: unknown = null;
    try { stored = JSON.parse(localStorage.getItem(ANCHOR_KEY) ?? "null"); } catch { /* broken: replace */ }
    const next = nextAnchor(p, stored);
    if (next === null) localStorage.removeItem(ANCHOR_KEY);
    else if (next) localStorage.setItem(ANCHOR_KEY, JSON.stringify(next));
    clock.anchor = parseAnchor(JSON.parse(localStorage.getItem(ANCHOR_KEY) ?? "null"));
    window.addEventListener("storage", (e: StorageEvent) => {
      if (e.key === ANCHOR_KEY) clock.anchor = parseAnchor(JSON.parse(e.newValue ?? "null"));
    });
  } catch {
    if (p && p !== "off") clock.anchor = p;
  }
  return clock;
}
