/** The spoiler-free Crew card a player can copy into the chat themselves (no m.room.message). */
import { CARD_SYMBOL } from "./feedback";
import type { DayBoard } from "./day";

export function crewCard(b: DayBoard, streak: number, book: number, initialOf: (mxid: string) => string, lang: "en" | "de"): string {
  const t = lang === "de"
    ? { title: "Pollys Geheimwort", solved: (n: number) => `geknackt mit ${n}/8!`, missed: "nicht geknackt", open: (n: number) => `${n}/8 Kekse`, foot: `Serie ${streak} · Buch ${book}` }
    : { title: "Polly's Secret Word", solved: (n: number) => `cracked in ${n}/8!`, missed: "not cracked", open: (n: number) => `${n}/8 crackers`, foot: `Streak ${streak} · Book ${book}` };
  const n = b.counted.length;
  const status = b.state === "solved" ? t.solved(n) : b.state === "missed" ? t.missed : t.open(n);
  const lines = b.counted.map((g) => g.marks.map((m) => CARD_SYMBOL[m]).join("") + " " + initialOf(g.sender));
  return [`${t.title} - ${b.day} - ${status}`, ...lines, t.foot].join("\n");
}
