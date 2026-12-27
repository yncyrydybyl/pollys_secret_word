/*
 * Reads the human-edited word sources in words-src/ and returns the final lists (uppercase).
 * Shared by tools/build-words.ts and the word-list tests, so the generated data can never drift
 * from the sources without a failing test.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "words-src");

function words(file: string): string[] {
  return readFileSync(join(SRC, file), "utf8")
    .split("\n")
    .filter((l) => !l.startsWith("#"))
    .join(" ")
    .split(/\s+/)
    .filter(Boolean);
}

const up = (w: string) => w.toLocaleUpperCase("de-DE");
const five = (w: string) => [...w].length === 5;

export function blocklist(): Set<string> {
  return new Set(words("blocklist.txt").map(up));
}

/** German forms generated from regular adjective and verb stems (see the file headers). */
export function germanGenerated(): string[] {
  const out: string[] = [];
  for (const a of words("de.adj.txt")) {
    const n = [...a].length;
    if (n === 3) out.push(a + "en", a + "er", a + "em", a + "es");
    else if (n === 4 && a.endsWith("e")) out.push(a + "n", a + "r", a + "m", a + "s");
    else if (n === 4) out.push(a + "e");
  }
  for (const v of words("de.verbs.txt")) {
    out.push(v + "e");
    if (!/[dt]$/.test(v)) out.push(v + "t");
  }
  return out.filter(five);
}

export interface WordLists {
  answers: string[];
  accepted: string[];
}

export function sourceLists(lang: "en" | "de"): WordLists {
  const block = blocklist();
  const answers = [...new Set(words(`${lang}.answers.txt`).map(up))].sort();
  const extra = lang === "en" ? words("en.scowl.txt") : [...words("de.extra.txt"), ...germanGenerated()];
  const accepted = [...new Set([...answers, ...extra.map(up)])].filter((w) => five(w) && !block.has(w)).sort();
  return { answers, accepted };
}
