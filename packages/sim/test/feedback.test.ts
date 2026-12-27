import { describe, expect, it } from "vitest";
import { countCrisp, feedback, keyTints, type Mark } from "../src";

const f = (s: string, g: string) => feedback(s, g).map((m) => ({ crisp: "C", wobbly: "W", swallowed: "-" })[m]).join("");

describe("feedback", () => {
  it("marks right spot, wrong spot and missing letters", () => {
    expect(f("CRANE", "CRANE")).toBe("CCCCC");
    expect(f("CRANE", "NACRE")).toBe("WWWWC");
    expect(f("CRANE", "BOOST")).toBe("-----");
  });
  it("uses the two-pass rule for duplicate letters", () => {
    expect(f("APPLE", "PAPAL")).toBe("WWC-W");
    expect(f("ABBEY", "BABES")).toBe("WWCC-");
    expect(f("SPEED", "EERIE")).toBe("WW---");
    expect(f("LEVEL", "EELLE")).toBe("WCWW-");
    expect(f("ROBOT", "OOOOO")).toBe("-C-C-");
  });
  it("treats umlauts as their own letters", () => {
    expect(f("KÄFER", "KAFFE")).toBe("C-C-W");
    expect(f("ÄPFEL", "APFEL")).toBe("-CCCC");
  });
  it("counts crisp letters", () => {
    expect(countCrisp(feedback("CRANE", "CRATE"))).toBe(4);
  });
  it("tints keys with the best mark known", () => {
    const lines: { word: string; marks: Mark[] }[] = [
      { word: "NACRE", marks: feedback("CRANE", "NACRE") },
      { word: "CRISP", marks: feedback("CRANE", "CRISP") },
    ];
    const t = keyTints(lines);
    expect(t.get("C")).toBe("crisp");
    expect(t.get("N")).toBe("wobbly");
    expect(t.get("I")).toBe("swallowed");
    expect(t.has("Z")).toBe(false);
  });
});
