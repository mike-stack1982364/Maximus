import { describe, expect, it } from "vitest";
import { compareOrdinal, periodicScale } from "./math.js";

describe("causal-law integer multipliers", () => {
  it.each([
    { base: 5, numerator: 150, denominator: 100 },
    { base: 5, numerator: 145, denominator: 100 },
    { base: 1, numerator: 125, denominator: 100 },
    { base: 3, numerator: 120, denominator: 100 },
  ])("matches $numerator% exactly across its integer cycle", ({ base, numerator, denominator }) => {
    const total = Array.from({ length: denominator }, (_, phase) =>
      periodicScale(base, numerator, denominator, phase),
    ).reduce((sum, value) => sum + value, 0);
    expect(total).toBe(base * numerator);
  });

  it("is deterministic for negative and wrapped phases", () => {
    expect(periodicScale(5, 150, 100, -1)).toBe(periodicScale(5, 150, 100, 99));
    expect(periodicScale(5, 145, 100, 237)).toBe(periodicScale(5, 145, 100, 37));
  });

  it("uses locale-independent ordinal ordering", () => {
    expect(["timber", "insight", "ore"].sort(compareOrdinal)).toEqual(["insight", "ore", "timber"]);
  });
});
