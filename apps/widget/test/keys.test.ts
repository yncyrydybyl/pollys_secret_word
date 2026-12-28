import { describe, expect, it } from "vitest";
import { enterFeeds, SCREEN_KEY, type KeyTarget } from "../src/ui/keys";

/** A stand-in for a focused element: `button` is what closest("button") finds, `inKbd` whether it is a screen key. */
const el = (button: "none" | "screen" | "other"): KeyTarget => ({
  closest: (sel: string) => {
    expect(sel).toBe("button");
    if (button === "none") return null;
    return { matches: (m: string) => m === SCREEN_KEY && button === "screen" };
  },
});

describe("physical Enter", () => {
  it("feeds when nothing or the page body has focus", () => {
    expect(enterFeeds(null)).toBe(true);
    expect(enterFeeds(undefined)).toBe(true);
    expect(enterFeeds({})).toBe(true); // window / document: no closest()
    expect(enterFeeds(el("none"))).toBe(true);
  });

  it("feeds when a screen key kept focus after a click, instead of typing that letter again", () => {
    expect(enterFeeds(el("screen"))).toBe(true);
  });

  it("leaves other focused buttons alone, so Enter still runs them", () => {
    expect(enterFeeds(el("other"))).toBe(false);
  });
});
