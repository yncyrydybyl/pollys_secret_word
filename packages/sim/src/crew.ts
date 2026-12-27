/*
 * Crew progress, all derived from day summaries (never stored as truth): streak, best streak,
 * Polly's mood, the vocabulary book, tricks, pennants and the sky (GAME.md §3.5, §5).
 */
import { hash32 } from "./rng";
import { addDays, dayDiff } from "./time";
import { guessersOf, type DayBoard } from "./day";

export type DayStatus = "open" | "solved" | "missed" | "napped";

export interface DaySummary {
  day: string;
  status: DayStatus;
  /** Counted crackers that day. */
  n: number;
  word: string;
  solvedBy?: string;
  guessers: string[];
  /** Where the status came from: the room's own events or only ledger claims. */
  source: "events" | "ledger";
}

export function summarize(b: DayBoard): DaySummary {
  return {
    day: b.day,
    status: b.state,
    n: b.counted.length,
    word: b.secret,
    ...(b.solvedBy ? { solvedBy: b.solvedBy } : {}),
    guessers: guessersOf(b),
    source: "events",
  };
}

export type Mood = "happy" | "sulking" | "sleepy" | "idle";
export type Sky = "dawn" | "day" | "sunset" | "aurora";

export interface BookPage {
  day: string;
  word: string;
  solvedBy?: string;
  n: number;
  /** Seed for the sticker decoration (frame, doodles, colour). */
  deco: number;
}

export interface Trick {
  at: number;
  id: "hat" | "nickname" | "shanty" | "eyepatch" | "fan" | "telescope" | "bowtie" | "golden_perch";
}

export const TRICKS: readonly Trick[] = [
  { at: 5, id: "hat" },
  { at: 10, id: "nickname" },
  { at: 15, id: "shanty" },
  { at: 20, id: "eyepatch" },
  { at: 25, id: "fan" },
  { at: 30, id: "telescope" },
  { at: 40, id: "bowtie" },
  { at: 50, id: "golden_perch" },
];

export const tricksFor = (bookSize: number) => TRICKS.filter((t) => bookSize >= t.at);
export const nextTrick = (bookSize: number) => TRICKS.find((t) => bookSize < t.at);

/** One small pennant per streak day up to 14; beyond that one big flag per full week plus the rest. */
export function pennants(streak: number): { small: number; flags: number } {
  if (streak <= 14) return { small: Math.max(0, streak), flags: 0 };
  return { small: streak % 7, flags: Math.floor(streak / 7) };
}

export function skyFor(bestStreak: number): Sky {
  return bestStreak >= 30 ? "aurora" : bestStreak >= 14 ? "sunset" : bestStreak >= 7 ? "day" : "dawn";
}

export interface CrewState {
  today: string;
  streak: number;
  bestStreak: number;
  mood: Mood;
  book: BookPage[];
  tricks: Trick[];
  pennants: { small: number; flags: number };
  sky: Sky;
  /** Streak and book size right after each known day (for medals). */
  streakAt: Map<string, number>;
  bookAt: Map<string, number>;
  /** Status per day from the first known day to today (missing days filled in as napped). */
  timeline: DaySummary[];
}

/** Longest history walked; older days are ignored. */
export const MAX_HISTORY = 800;

export function crewState(roomId: string, summaries: ReadonlyMap<string, DaySummary>, today: string, wordOf: (day: string) => string): CrewState {
  const known = [...summaries.keys()].filter((d) => d <= today).sort();
  let first = known[0] ?? today;
  if (dayDiff(first, today) > MAX_HISTORY) first = addDays(today, -MAX_HISTORY);
  const timeline: DaySummary[] = [];
  const streakAt = new Map<string, number>();
  const bookAt = new Map<string, number>();
  const book: BookPage[] = [];
  let streak = 0, best = 0;
  for (let d = first; d <= today; d = addDays(d, 1)) {
    const s = summaries.get(d) ?? { day: d, status: d < today ? "napped" : "open", n: 0, word: wordOf(d), guessers: [], source: "ledger" as const };
    timeline.push(s);
    if (s.status === "solved") {
      streak++;
      book.push({ day: d, word: s.word, ...(s.solvedBy ? { solvedBy: s.solvedBy } : {}), n: s.n, deco: hash32(`${roomId}|${d}`) });
    } else if (s.status === "missed") streak = 0;
    best = Math.max(best, streak);
    streakAt.set(d, streak);
    bookAt.set(d, book.length);
  }
  return {
    today,
    streak,
    bestStreak: best,
    mood: moodOf(timeline, today, streak),
    book,
    tricks: tricksFor(book.length),
    pennants: pennants(streak),
    sky: skyFor(best),
    streakAt,
    bookAt,
    timeline,
  };
}

function moodOf(timeline: readonly DaySummary[], today: string, streak: number): Mood {
  const last = timeline[timeline.length - 1];
  if (last?.day === today && last.status === "solved") return "happy";
  for (let i = timeline.length - 1; i >= 0; i--) {
    const s = timeline[i]!;
    if (s.status === "open" || s.status === "napped") continue;
    if (s.status === "missed") return "sulking";
    break;
  }
  const last3 = timeline.filter((s) => s.day < today).slice(-3);
  if (last3.length === 3 && last3.every((s) => s.status === "napped")) return "sleepy";
  if (streak > 0) return "happy";
  return "idle";
}

/** The finished day before `day` that was not napped, if any. */
export function previousPlayed(timeline: readonly DaySummary[], day: string): DaySummary | undefined {
  for (let i = timeline.length - 1; i >= 0; i--) {
    const s = timeline[i]!;
    if (s.day >= day) continue;
    if (s.status === "solved" || s.status === "missed") return s;
  }
  return undefined;
}
