import { describe, expect, it } from "vitest";
import { createRng, hash32, mixSeed, mulberry32, pick, shuffle } from "../src";

describe("rng", () => {
  it("hash32 is FNV-1a (pinned)", () => {
    expect(hash32("")).toBe(0x811c9dc5);
    expect(hash32("a")).toBe(0xe40c292c);
    expect(hash32("polly")).toBe(hash32("polly"));
    expect(hash32("!a:x|en|2026-12-27")).not.toBe(hash32("!b:x|en|2026-12-27"));
  });
  it("mulberry32 is deterministic and in [0,1)", () => {
    const a = mulberry32(42), b = mulberry32(42);
    for (let i = 0; i < 1000; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
  it("mixSeed decorrelates neighbour seeds", () => {
    expect(new Set([1, 2, 3].map(mixSeed)).size).toBe(3);
    expect(createRng(1)()).not.toBeCloseTo(createRng(2)(), 3);
  });
  it("pick covers the range evenly enough", () => {
    const next = mulberry32(7);
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 4000; i++) counts[pick(next, 4)]!++;
    for (const c of counts) expect(c).toBeGreaterThan(850);
  });
  it("shuffle is a deterministic permutation", () => {
    const a = shuffle([1, 2, 3, 4, 5, 6, 7, 8], mulberry32(3));
    expect(a).toEqual(shuffle([1, 2, 3, 4, 5, 6, 7, 8], mulberry32(3)));
    expect([...a].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});
