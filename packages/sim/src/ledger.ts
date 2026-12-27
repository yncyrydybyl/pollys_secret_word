/*
 * Each player's own ledger (state event, state_key = own mxid): a cache that survives partial
 * history. Merged add-only: a day can go unknown -> napped -> missed -> solved, never back.
 * Days known from real events always beat ledger claims (GAME.md §6.1).
 */
import { parseDigest, type DigestDay } from "./digest";
import type { DaySummary, DayStatus } from "./crew";
import { cleanName, PROTOCOL } from "./parse";
import { isDay } from "./time";

export const LEDGER_DAYS = 400;
export const LEDGER_RECENT = 14;

export interface LedgerContent {
  v: 1;
  ts: number;
  name?: string;
  days: [string, 0 | 1, number][];
  recent: DigestDay[];
}

export interface Ledger {
  sender: string;
  ts: number;
  name?: string;
  days: Map<string, { solved: boolean; n: number }>;
  recent: DigestDay[];
}

export type ClaimStatus = Exclude<DayStatus, "open">;
const RANK: Record<ClaimStatus, number> = { napped: 0, missed: 1, solved: 2 };

export function parseLedger(content: unknown, sender: string): Ledger | null {
  if (!content || typeof content !== "object") return null;
  const c = content as Record<string, unknown>;
  if (c.v !== PROTOCOL || typeof c.ts !== "number" || !Number.isFinite(c.ts) || !Array.isArray(c.days)) return null;
  const days = new Map<string, { solved: boolean; n: number }>();
  const rows = c.days
    .filter((r): r is [string, number, number] => Array.isArray(r) && isDay(r[0]) && (r[1] === 0 || r[1] === 1) && Number.isInteger(r[2]) && r[2] >= 0 && r[2] <= 8)
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .slice(0, LEDGER_DAYS);
  for (const [d, s, n] of rows) {
    if (s === 1 && n < 1) continue;
    if (!days.has(d)) days.set(d, { solved: s === 1, n });
  }
  const recent = parseDigest({ v: 1, days: Array.isArray(c.recent) ? c.recent.slice(0, LEDGER_RECENT) : [] })?.days ?? [];
  const name = cleanName(c.name);
  return { sender, ts: c.ts, ...(name ? { name } : {}), days, recent };
}

export function claimOf(x: { solved: boolean; n: number }): ClaimStatus {
  return x.solved ? "solved" : x.n > 0 ? "missed" : "napped";
}

/** The strongest claim per day over all ledgers (solving cannot come from partial history). */
export function mergeClaims(ledgers: readonly Ledger[]): Map<string, { status: ClaimStatus; n: number }> {
  const out = new Map<string, { status: ClaimStatus; n: number }>();
  for (const l of ledgers)
    for (const [d, x] of l.days) {
      const st = claimOf(x);
      const cur = out.get(d);
      if (!cur || RANK[st] > RANK[cur.status] || (st === cur.status && x.n > cur.n)) out.set(d, { status: st, n: x.n });
    }
  return out;
}

/** Builds my ledger from the finished days I know (plus the digest of recent days). */
export function buildLedger(now: number, summaries: readonly DaySummary[], recent: readonly DigestDay[], name?: string): LedgerContent {
  const days = summaries
    .filter((s) => s.status !== "open")
    .sort((a, b) => (a.day < b.day ? 1 : -1))
    .slice(0, LEDGER_DAYS)
    .map((s) => [s.day, s.status === "solved" ? 1 : 0, s.n] as [string, 0 | 1, number]);
  const n = cleanName(name);
  return { v: 1, ts: now, ...(n ? { name: n } : {}), days, recent: recent.slice(0, LEDGER_RECENT) };
}
