import { describe, expect, it } from "vitest";
import { TIERS, tierFor } from "./verdict";

describe("tierFor", () => {
  it.each([
    [0, "dont-trust"],
    [20, "dont-trust"],
    [20.4, "dont-trust"], // rounds to 20
    [20.5, "caution"], // rounds to 21
    [21, "caution"],
    [50, "caution"],
    [51, "trustworthy"],
    [70, "trustworthy"],
    [71, "very-likely"],
    [100, "very-likely"],
    [-5, "dont-trust"], // clamped
    [140, "very-likely"], // clamped
  ])("score %s -> %s", (score, id) => {
    expect(tierFor(score).id).toBe(id);
  });
});

describe("TIERS", () => {
  it("cover 0-100 with no gaps or overlaps", () => {
    expect(TIERS[0].min).toBe(0);
    expect(TIERS[TIERS.length - 1].max).toBe(100);
    for (let i = 1; i < TIERS.length; i++) {
      expect(TIERS[i].min).toBe(TIERS[i - 1].max + 1);
    }
  });
});
