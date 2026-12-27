import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { answers, compareWords, decodeWords, isAccepted } from "../packages/sim/src";
import { EN_ACCEPTED } from "../packages/sim/src/words/en.accepted";
import { DE_ACCEPTED } from "../packages/sim/src/words/de.accepted";
import { blocklist, sourceLists } from "./wordsrc";

const WORDS = join(dirname(fileURLToPath(import.meta.url)), "..", "packages", "sim", "src", "words");

describe.each(["en", "de"] as const)("generated %s lists", (lang) => {
  const src = sourceLists(lang);
  it("match words-src exactly (run `npm run words` after editing the sources)", () => {
    expect([...answers(lang)].sort(compareWords)).toEqual([...src.answers].sort(compareWords));
    const acc = decodeWords(lang === "en" ? EN_ACCEPTED : DE_ACCEPTED);
    expect(acc).toEqual([...src.accepted].sort(compareWords));
  });
  it("contain no blocked word, as answer or as guess", () => {
    for (const w of blocklist()) {
      expect(answers(lang)).not.toContain(w);
      expect(isAccepted(lang, w)).toBe(false);
    }
  });
});

describe("bundle budget", () => {
  it("all word data stays under 150 KB gzip", () => {
    const files = ["en.answers.ts", "en.accepted.ts", "de.answers.ts", "de.accepted.ts"];
    const size = files.reduce((n, f) => n + gzipSync(readFileSync(join(WORDS, f))).length, 0);
    expect(size).toBeLessThan(150_000);
  });
  it("answers are not readable at a glance in the bundle", () => {
    const raw = readFileSync(join(WORDS, "en.answers.ts"), "utf8");
    expect(raw).not.toMatch(/APPLE|CLOUD|PERCH/);
  });
});

describe("sim purity", () => {
  it("packages/sim/src never reads the clock or Math.random", async () => {
    const { readdirSync } = await import("node:fs");
    const root = join(WORDS, "..");
    const files = readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith(".ts"));
    for (const f of files) expect(readFileSync(join(root, f), "utf8"), f).not.toMatch(/Math\.random\(|Date\.now\(|new Date\(\)|performance\.now\(/);
  });
});
