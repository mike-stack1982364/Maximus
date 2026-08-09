import { describe, expect, it } from "vitest";
import { CAUSAL_LAWS, GameSimulation } from "@axiarch/sim";

describe("causal-law selection and disclosure", () => {
  it("selects exactly one fixed law per family", () => {
    const simulation = new GameSimulation({ seed: 999 });
    const first = simulation.getSnapshot();
    simulation.step(2_000);
    const later = simulation.getSnapshot();

    expect(first.laws).toHaveLength(3);
    expect(new Set(first.laws.map((law) => law.family))).toEqual(
      new Set(["material", "weather", "ecology"]),
    );
    expect(later.laws.map((law) => law.id)).toEqual(first.laws.map((law) => law.id));
  });

  it("does not reveal unearned numeric effects to a player perspective", () => {
    const simulation = new GameSimulation({ seed: 12_345 });
    const player = simulation.getSnapshot(1, false);
    const omniscient = simulation.getSnapshot();
    const semanticIds = omniscient.laws.map((law) => law.id);

    expect(player.laws.every((law) => !law.discovered)).toBe(true);
    expect(player.laws.every((law) => law.effect === undefined)).toBe(true);
    expect(player.laws.every((law) => law.revealedId === undefined)).toBe(true);
    expect(player.laws.every((law) => law.hint.length > 0)).toBe(true);
    expect(player.laws.map((law) => law.id)).toEqual(
      player.laws.map((law) => `law-slot-${law.family}`),
    );
    const filteredJson = JSON.stringify(player);
    for (const semanticId of semanticIds) expect(filteredJson).not.toContain(semanticId);
    expect(omniscient.laws.every((law) => law.discovered)).toBe(true);
    expect(omniscient.laws.every((law) => (law.effect?.length ?? 0) > 0)).toBe(true);
    expect(omniscient.laws.every((law) => law.revealedId === undefined)).toBe(true);
  });

  it("covers every shipped law across the deterministic seed corpus", () => {
    const selected = new Set<string>();
    for (let seed = 1; seed <= 192; seed += 1) {
      const simulation = new GameSimulation({ seed });
      for (const law of simulation.getSnapshot().laws) selected.add(law.id);
    }
    const shipped = new Set(
      Object.values(CAUSAL_LAWS).flatMap((laws) => laws.map((law) => law.id)),
    );
    expect(selected).toEqual(shipped);
  });

  it("keeps public law definitions coherent and bounded", () => {
    const definitions = Object.values(CAUSAL_LAWS).flat();
    expect(new Set(definitions.map((law) => law.id)).size).toBe(definitions.length);
    for (const law of definitions) {
      expect(law.id).toMatch(/^[a-z][a-z0-9-]+$/);
      expect(law.title.length).toBeGreaterThan(0);
      expect(law.hint.length).toBeGreaterThan(0);
      expect(law.effect.length).toBeGreaterThan(0);
      expect(law.evidenceRequired).toBeGreaterThanOrEqual(3);
      expect(law.evidenceRequired).toBeLessThanOrEqual(20);
    }
  });
});
