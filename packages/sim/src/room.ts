/*
 * The replay model: from everything a client knows about the room (config state, guess and pass
 * events, digests, ledgers) to the full view. Pure: two clients with the same known events get
 * the same view, whatever order they learned them in.
 */
import { configForDay, todayKey, type ConfigEntry } from "./config";
import { crewState, summarize, type CrewState, type DaySummary } from "./crew";
import { buildDay, type DayBoard, type RoomEvent } from "./day";
import { digestEvents, mergeEvents, type KnownEvent } from "./digest";
import { mergeClaims, type Ledger } from "./ledger";
import { claimedDay } from "./parse";
import { secretFor } from "./secret";
import { addDays } from "./time";
import { MAX_HISTORY } from "./crew";

export interface RoomInput {
  roomId: string;
  config: readonly ConfigEntry[];
  events: readonly RoomEvent[];
  ledgers: readonly Ledger[];
  /** Server time estimate (latest origin_server_ts seen, or the UI clock corrected by it). */
  now: number;
}

export interface RoomView {
  roomId: string;
  now: number;
  today: string;
  todayBoard: DayBoard;
  boards: Map<string, DayBoard>;
  summaries: Map<string, DaySummary>;
  crew: CrewState;
  /** Every user seen as guesser, passer, pass receiver or ledger owner. */
  players: Set<string>;
  names: Map<string, string>;
}

export function wordForDay(roomId: string, config: readonly ConfigEntry[], day: string): string {
  return secretFor(roomId, configForDay(config, day).lang, day);
}

export function foldRoom(input: RoomInput): RoomView {
  const { roomId, config, now } = input;
  const today = todayKey(config, now);
  const oldest = addDays(today, -MAX_HISTORY);

  const known = new Map<string, KnownEvent>();
  mergeEvents(known, input.events, "room");
  for (const l of input.ledgers) mergeEvents(known, digestEvents(l.recent), "digest");

  const byDay = new Map<string, RoomEvent[]>();
  for (const e of known.values()) {
    const d = claimedDay(e.content);
    if (!d || d > today || d < oldest) continue;
    let list = byDay.get(d);
    if (!list) byDay.set(d, (list = []));
    list.push(e);
  }
  if (!byDay.has(today)) byDay.set(today, []);

  const boards = new Map<string, DayBoard>();
  for (const [day, events] of byDay) boards.set(day, buildDay({ roomId, day, config, events, now }));

  const claims = mergeClaims(input.ledgers);
  const summaries = new Map<string, DaySummary>();
  const days = new Set([...boards.keys(), ...[...claims.keys()].filter((d) => d < today && d >= oldest)]);
  for (const day of days) {
    const b = boards.get(day);
    const c = claims.get(day);
    if (b && b.counted.length > 0) summaries.set(day, summarize(b));
    else if (c && day < today) summaries.set(day, { day, status: c.status, n: c.status === "napped" ? 0 : c.n, word: b?.secret ?? wordForDay(roomId, config, day), guessers: [], source: "ledger" });
    else if (b) summaries.set(day, summarize(b));
  }

  const players = new Set<string>();
  const names = new Map<string, string>();
  for (const b of boards.values()) {
    for (const g of b.counted) players.add(g.sender);
    for (const p of b.passes) players.add(p.sender).add(p.to);
  }
  for (const l of input.ledgers) {
    players.add(l.sender);
    if (l.name) names.set(l.sender, l.name);
  }

  const crew = crewState(roomId, summaries, today, (d) => wordForDay(roomId, config, d));
  return { roomId, now, today, todayBoard: boards.get(today)!, boards, summaries, crew, players, names };
}
