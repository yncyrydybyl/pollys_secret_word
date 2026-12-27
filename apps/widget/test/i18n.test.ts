import { describe, expect, it } from "vitest";
import { dicts } from "../src/i18n";

const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("i18n", () => {
  it("has every key in both languages with the same placeholders", () => {
    const keys = Object.keys(dicts.en) as (keyof typeof dicts.en)[];
    expect(Object.keys(dicts.de).sort()).toEqual([...keys].sort());
    for (const k of keys) {
      expect(dicts.de[k].trim(), k).not.toBe("");
      expect(vars(dicts.de[k]), k).toEqual(vars(dicts.en[k]));
    }
  });

  it("speaks to the player with 'du', never 'Sie' (as a polite address)", () => {
    for (const [k, s] of Object.entries(dicts.de)) {
      expect(/\b(Sie|Ihr|Ihnen|Ihre)\b/.test(s.replace("Sie krächzt", "")), `${k}: ${s}`).toBe(false);
    }
  });

  it("never uses the classic green/yellow/grey tile words for feedback", () => {
    for (const s of [...Object.values(dicts.en), ...Object.values(dicts.de)]) expect(/\b(green|yellow|grün|gelb)\b/i.test(s), s).toBe(false);
  });
});
