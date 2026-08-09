import { describe, expect, it } from "vitest";
import type { GameConfig, SerializedSimulation } from "@axiarch/protocol";
import { GameSimulation, replayMatch } from "@axiarch/sim";

const AI_CONFIG: GameConfig = {
  seed: 0x4a17_2c91,
  mapWidth: 48,
  mapHeight: 36,
  maxTicks: 8_000,
  players: [
    { id: 1, name: "North", controller: "ai", team: 1 },
    { id: 2, name: "South", controller: "ai", team: 2 },
  ],
  victoryRoutes: ["conquest", "convergence", "horizon"],
};

describe("authoritative determinism", () => {
  it("produces identical hashes under different step batching", () => {
    const coarse = new GameSimulation(AI_CONFIG);
    const fine = new GameSimulation(AI_CONFIG);

    for (let interval = 0; interval < 24; interval += 1) {
      coarse.step(137);
      fine.step(41);
      fine.step(53);
      fine.step(43);
      expect(fine.tick).toBe(coarse.tick);
      expect(fine.getStateHash()).toBe(coarse.getStateHash());
      expect(fine.getSnapshot()).toEqual(coarse.getSnapshot());
      if (coarse.ended) break;
    }
  }, 15_000);

  it("continues identically after canonical JSON save/restore", () => {
    const uninterrupted = new GameSimulation({ ...AI_CONFIG, seed: 91_337 });
    uninterrupted.step(1_750);
    const serialized = JSON.parse(
      JSON.stringify(uninterrupted.serialize()),
    ) as SerializedSimulation;
    const restored = GameSimulation.fromSerialized(serialized);

    expect(restored.tick).toBe(uninterrupted.tick);
    expect(restored.getStateHash()).toBe(uninterrupted.getStateHash());

    for (let interval = 0; interval < 12; interval += 1) {
      uninterrupted.step(113);
      restored.step(113);
      expect(restored.getStateHash()).toBe(uninterrupted.getStateHash());
      if (uninterrupted.ended) break;
    }
  });

  it("replays autonomous AI through the same public rules", () => {
    const original = new GameSimulation({ ...AI_CONFIG, seed: 144_007 });
    original.step(1_800);
    const replay = original.getReplay();
    const result = replayMatch(replay);

    expect(result.matched).toBe(true);
    expect(result.actualHash).toBe(result.expectedHash);
    expect(result.simulation.tick).toBe(original.tick);
    expect(result.simulation.getStateHash()).toBe(original.getStateHash());
  });
});
