/*
 * The secret word of a day: answers[lang][pick(hash32(roomId|lang|day))] with mulberry32, skipping
 * any word that was this room's answer (in the same language) in the 365 day keys before. To make
 * "the days before" well defined, each (room, language) walks one chain from EPOCH; days before
 * EPOCH use the plain draw.
 */
import { hash32, mulberry32, pick } from "./rng";
import { addDays, dayDiff } from "./time";
import { answers, type Lang } from "./words";

export const EPOCH = "2026-01-01";
export const NO_REPEAT_DAYS = 365;
const MAX_CHAINS = 16;

interface Chain {
  words: string[];
  last: Map<string, number>;
}
const chains = new Map<string, Chain>();

function draw(roomId: string, lang: Lang, day: string, skip?: (w: string) => boolean): string {
  const list = answers(lang);
  const next = mulberry32(hash32(`${roomId}|${lang}|${day}`));
  let w = list[pick(next, list.length)]!;
  for (let k = 0; skip && skip(w) && k < 64; k++) w = list[pick(next, list.length)]!;
  return w;
}

export function secretFor(roomId: string, lang: Lang, day: string): string {
  const i = dayDiff(EPOCH, day);
  if (i < 0) return draw(roomId, lang, day);
  const key = `${roomId}|${lang}`;
  let c = chains.get(key);
  if (!c) {
    if (chains.size >= MAX_CHAINS) chains.delete(chains.keys().next().value!);
    c = { words: [], last: new Map() };
    chains.set(key, c);
  }
  const ch = c;
  while (ch.words.length <= i) {
    const n = ch.words.length;
    const w = draw(roomId, lang, addDays(EPOCH, n), (x) => {
      const l = ch.last.get(x);
      return l !== undefined && n - l <= NO_REPEAT_DAYS;
    });
    ch.words.push(w);
    ch.last.set(w, n);
  }
  return ch.words[i]!;
}

/** Test hook: forget the cached chains. */
export function clearSecretCache(): void {
  chains.clear();
}
