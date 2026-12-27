import { describe, expect, it } from "vitest";
import { ALPHABET, acceptedSize, answers, compareWords, decodeWords, encodeWords, fromBase64, isAccepted, LANGS, LETTERS, normalizeWord, toBase64 } from "../src";

describe("codec", () => {
  it("round-trips words with and without a key", () => {
    const words = ["ÄPFEL", "APPLE", "APPLY", "ZEBRA", "ÜBRIG", "ABEND", "ÖLIGE"];
    const sorted = [...words].sort(compareWords);
    expect(decodeWords(encodeWords(words))).toEqual(sorted);
    expect(decodeWords(encodeWords(words, "k"), "k")).toEqual(sorted);
    expect(encodeWords(words, "k")).not.toBe(encodeWords(words));
  });
  it("base64 round-trips all lengths", () => {
    for (let n = 0; n < 20; n++) {
      const b = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) & 255);
      expect([...fromBase64(toBase64(b))]).toEqual([...b]);
    }
  });
  it("rejects broken data instead of returning junk", () => {
    expect(() => decodeWords("////")).toThrow();
    expect(() => encodeWords(["TOOLONG"])).toThrow();
  });
  it("umlauts are single letters after Z", () => {
    expect(ALPHABET.length).toBe(29);
    expect(compareWords("ZZZZZ", "ÄAAAA")).toBeLessThan(0);
  });
});

describe.each(LANGS)("word list %s", (lang) => {
  const list = answers(lang);
  it("answers: 5 letters of the language, unique, all accepted", () => {
    expect(new Set(list).size).toBe(list.length);
    for (const w of list) {
      expect([...w]).toHaveLength(5);
      for (const ch of w) expect(LETTERS[lang]).toContain(ch);
      expect(isAccepted(lang, w)).toBe(true);
    }
  });
  it("has the pinned sizes", () => {
    expect(list.length).toBeGreaterThan(lang === "en" ? 1150 : 750);
    expect(acceptedSize(lang)).toBeGreaterThan(lang === "en" ? 5000 : 1800);
  });
  it("is shuffled (not alphabetical) and stable", () => {
    const sorted = [...list].sort(compareWords);
    expect(list).not.toEqual(sorted);
    expect(answers(lang)).toBe(list);
  });
  it("never accepts words with other letters or lengths", () => {
    expect(isAccepted(lang, "ABCD")).toBe(false);
    expect(isAccepted(lang, "QQQQQ")).toBe(false);
    expect(normalizeWord(lang, "abc")).toBeNull();
  });
});

describe("German specifics", () => {
  it("normalizes umlauts and refuses ß", () => {
    expect(normalizeWord("de", "äpfel")).toBe("ÄPFEL");
    expect(normalizeWord("de", "straß")).toBeNull();
    expect(normalizeWord("en", "äpfel")).toBeNull();
    expect(isAccepted("de", "KÄFER")).toBe(true);
  });
  it("has no ß anywhere", () => {
    for (const w of answers("de")) expect(w).not.toContain("ß");
  });
});
