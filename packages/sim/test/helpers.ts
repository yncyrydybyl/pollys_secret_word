import { answers, dayKey, localMinutes, secretFor, type Lang, type RoomEvent } from "../src";

export const ROOM = "!ship:polly.test";
export const A = "@ana:x", B = "@ben:x", C = "@cleo:x", D = "@dan:x", E = "@eva:x";

/** Server ts for a wall-clock time "YYYY-MM-DDTHH:MM[:SS[.mmm]]" in `tz`. */
export function at(local: string, tz = "Europe/Berlin"): number {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.(\d{3}))?)?$/.exec(local);
  if (!m) throw new Error(local);
  const [y, mo, d, h, mi, s, ms] = m.slice(1).map((x) => Number(x ?? 0)) as number[];
  const base = Date.UTC(y!, mo! - 1, d!, h!, mi!, s!, ms!);
  for (let off = -14 * 60; off <= 14 * 60; off += 15) {
    const ts = base - off * 60_000;
    if (dayKey(ts, tz) === local.slice(0, 10) && localMinutes(ts, tz) === h! * 60 + mi!) return ts;
  }
  throw new Error(`no such local time ${local} in ${tz}`);
}

let n = 0;
export function guess(sender: string, day: string, word: string, ts: number, id = `$g${++n}`): RoomEvent {
  return { id, sender, ts, type: "guess", content: { v: 1, day, word } };
}
/** A guess sent by a player who saw nobody else in the room (solo rule). */
export function soloGuess(sender: string, day: string, word: string, ts: number, id = `$s${++n}`): RoomEvent {
  return { id, sender, ts, type: "guess", content: { v: 1, day, word, alone: true } };
}
export function pass(sender: string, to: string, day: string, ts: number, id = `$p${++n}`): RoomEvent {
  return { id, sender, ts, type: "pass", content: { v: 1, day, to } };
}

/** Accepted words that are not the secret, sharing no letter with each other where possible. */
export function wrongWords(roomId: string, lang: Lang, day: string, count: number): string[] {
  const secret = secretFor(roomId, lang, day);
  const out: string[] = [];
  for (const w of answers(lang)) {
    if (w === secret || out.includes(w)) continue;
    out.push(w);
    if (out.length === count) break;
  }
  return out;
}

export const BERLIN = [{ since: "2000-01-02", lang: "en" as const, tz: "Europe/Berlin" }];
export const BERLIN_DE = [{ since: "2000-01-02", lang: "de" as const, tz: "Europe/Berlin" }];

/** Small seeded shuffle for tests. */
export function shuffled<T>(arr: readonly T[], seed: number): T[] {
  const a = [...arr];
  let s = seed >>> 0 || 1;
  for (let i = a.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
