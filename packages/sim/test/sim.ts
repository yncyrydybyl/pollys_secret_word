/** A seeded room simulator for replay tests: plausible multi-day play by a small crew. */
import { addDays, answers, createRng, secretFor, type ConfigEntry, type RoomEvent } from "../src";
import { at, guess, pass } from "./helpers";

export interface SimRoom {
  roomId: string;
  config: ConfigEntry[];
  events: RoomEvent[];
  first: string;
  last: string;
}

export function simulateRoom(seed: number, days: number, first = "2026-11-01"): SimRoom {
  const r = createRng(seed);
  const roomId = `!sim${seed}:x`;
  const config: ConfigEntry[] = [{ since: "2000-01-02", lang: seed % 2 ? "de" : "en", tz: "Europe/Berlin" }];
  const lang = config[0]!.lang;
  const crew = ["@ana:x", "@ben:x", "@cleo:x", "@dan:x", "@eva:x"].slice(0, 2 + Math.floor(r() * 4));
  const list = answers(lang);
  const events: RoomEvent[] = [];
  let id = 0;
  for (let i = 0; i < days; i++) {
    const day = addDays(first, i);
    if (r() < 0.15) continue; // nobody played: napped
    const secret = secretFor(roomId, lang, day);
    const tries = 3 + Math.floor(r() * 10);
    let minute = 7 * 60;
    for (let k = 0; k < tries; k++) {
      minute += Math.floor(r() * 120);
      if (minute >= 24 * 60) minute = 24 * 60 + 5; // a few land after midnight (late)
      const hh = Math.floor(minute / 60), mm = minute % 60;
      const ts = hh >= 24 ? at(`${addDays(day, 1)}T00:0${mm % 10}`) : at(`${day}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`);
      const who = crew[Math.floor(r() * crew.length)]!;
      if (r() < 0.12) {
        const to = crew[Math.floor(r() * crew.length)]!;
        events.push(pass(who, to, day, ts, `$s${seed}-${++id}`));
        continue;
      }
      const knows = r() < 0.1 * k;
      const word = knows ? secret : r() < 0.05 ? "QQQQQ" : list[Math.floor(r() * list.length)]!;
      // same-ms collisions happen on purpose now and then
      events.push(guess(who, day, word, r() < 0.1 && events.length ? events[events.length - 1]!.ts : ts, `$s${seed}-${++id}`));
    }
  }
  return { roomId, config, events, first, last: addDays(first, days - 1) };
}
