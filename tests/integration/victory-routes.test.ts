import { describe, expect, it } from "vitest";
import { runHeadlessMatch } from "@axiarch/sim";

describe("victory-route reachability", () => {
  it("resolves the canonical conquest-only seed by destroying a rival command seat", () => {
    const result = runHeadlessMatch({
      seed: 2,
      maxTicks: 12_000,
      victoryRoutes: ["conquest"],
      players: [
        {
          id: 1,
          name: "Northstar",
          controller: "ai",
          team: 1,
          doctrine: "adaptive",
        },
        {
          id: 2,
          name: "Emberwake",
          controller: "ai",
          team: 2,
          doctrine: "adaptive",
        },
      ],
    });

    expect(result.route).toBe("conquest");
    expect(result.winnerId).toBe(2);
    expect(result.ticks).toBe(10_741);
    expect(result.finalHash).toBe("fc95c95fdc76cb2e");
    expect(result.terminalReason).toBe("Emberwake destroyed every rival command seat.");
  }, 30_000);
});
