/*
 * Medal decisions (GAME.md §7) and Marcade progress, as pure functions of the room view.
 * Crew medals go to every member who made a counted guess on the day that earned them.
 */
import { countCrisp } from "./feedback";
import { guessersOf, solvingGuess, type DayBoard } from "./day";
import { previousPlayed } from "./crew";
import type { RoomView } from "./room";

export type MedalId =
  | "first_cracker" | "polly_said_it" | "golden_beak" | "crew_mind" | "photo_finish" | "early_bird"
  | "generous_beak" | "feather_week" | "old_salt" | "bookworm" | "sulk_buster";

export interface MedalDef {
  id: MedalId;
  icon: string;
  en: string;
  de: string;
}

export const MEDALS: readonly MedalDef[] = [
  { id: "first_cracker", icon: "🍪", en: "First Cracker", de: "Erster Keks" },
  { id: "polly_said_it", icon: "🦜", en: "Polly Said It!", de: "Polly hat's gesagt!" },
  { id: "golden_beak", icon: "✨", en: "Golden Beak", de: "Goldschnabel" },
  { id: "crew_mind", icon: "🧠", en: "Crew Mind", de: "Crew-Köpfchen" },
  { id: "photo_finish", icon: "📸", en: "Photo Finish", de: "Fotofinish" },
  { id: "early_bird", icon: "🌅", en: "Early Bird", de: "Früher Vogel" },
  { id: "generous_beak", icon: "🎁", en: "Generous Beak", de: "Großzügiger Schnabel" },
  { id: "feather_week", icon: "🪶", en: "Feather Week", de: "Federwoche" },
  { id: "old_salt", icon: "⚓", en: "Old Salt", de: "Alter Seebär" },
  { id: "bookworm", icon: "📖", en: "Polly's Bookworm", de: "Pollys Bücherwurm" },
  { id: "sulk_buster", icon: "💛", en: "Sulk Buster", de: "Schmollbrecher" },
];

/** True when the solving guess used a cracker that `giver` passed to the solver. */
export function solvedWithPassFrom(b: DayBoard, giver: string): boolean {
  const g = solvingGuess(b);
  if (!g || g.evening) return false;
  const m = b.members[g.sender];
  if (!m) return false;
  // The solver's own 2 crackers come first; cracker number 3 and 4 came from passes, in order.
  const extra = g.nth - 2;
  return extra >= 0 && m.from[extra] === giver;
}

/** Every medal `me` has earned from what this client knows. */
export function earnedMedals(me: string, view: RoomView): Set<MedalId> {
  const out = new Set<MedalId>();
  const days = [...view.boards.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
  for (const b of days) {
    const mine = b.counted.filter((g) => g.sender === me);
    if (mine.length) out.add("first_cracker");
    const solver = solvingGuess(b);
    for (const g of mine) if (g !== solver && countCrisp(g.marks) >= 3) out.add("golden_beak");
    if (b.state !== "solved" || !solver) continue;
    if (solver.sender === me) out.add("polly_said_it");
    if (solvedWithPassFrom(b, me)) out.add("generous_beak");
    if (!mine.length) continue;
    if (guessersOf(b).length >= 4) out.add("crew_mind");
    if (b.counted.length === 8) out.add("photo_finish");
    if (b.counted.length <= 3) out.add("early_bird");
    const st = view.crew.streakAt.get(b.day) ?? 0;
    const prevSt = view.crew.streakAt.get(prevDay(view, b.day)) ?? 0;
    if (st >= 7 && prevSt < 7) out.add("feather_week");
    if (st >= 30 && prevSt < 30) out.add("old_salt");
    const bk = view.crew.bookAt.get(b.day) ?? 0;
    if (bk >= 30 && bk - 1 < 30) out.add("bookworm");
    if (previousPlayed(view.crew.timeline, b.day)?.status === "missed") out.add("sulk_buster");
  }
  return out;
}

function prevDay(view: RoomView, day: string): string {
  const tl = view.crew.timeline;
  const i = tl.findIndex((s) => s.day === day);
  return i > 0 ? tl[i - 1]!.day : "";
}

/** Stars for a solved day: 3 for at most 4 crackers, 2 for 5-6, 1 for 7-8. */
export function starsFor(n: number): 0 | 1 | 2 | 3 {
  return n < 1 ? 0 : n <= 4 ? 3 : n <= 6 ? 2 : n <= 8 ? 1 : 0;
}

/** `io.marcade.progress`: level = book size (cap 9999), stars of the last solved day. */
export function progressFor(view: RoomView): { stars: 0 | 1 | 2 | 3; level: number } {
  const last = view.crew.book[view.crew.book.length - 1];
  return { stars: last ? starsFor(last.n) : 0, level: Math.min(9999, view.crew.book.length) };
}

/** Feather Week progress 0..7 shown in the widget. */
export const featherWeekProgress = (view: RoomView) => Math.min(7, view.crew.streak);

export interface PersonalStats {
  fed: number;
  solves: number;
  crisp: number;
  passesGiven: number;
}

export function personalStats(me: string, view: RoomView): PersonalStats {
  const s: PersonalStats = { fed: 0, solves: 0, crisp: 0, passesGiven: 0 };
  for (const b of view.boards.values()) {
    for (const g of b.counted) if (g.sender === me) { s.fed++; s.crisp += countCrisp(g.marks); }
    if (b.solvedBy === me) s.solves++;
    s.passesGiven += b.passes.filter((p) => p.sender === me).length;
  }
  return s;
}
