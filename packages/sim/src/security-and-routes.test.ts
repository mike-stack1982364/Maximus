import { describe, expect, it } from "vitest";
import type { Command, EntitySnapshot, WorldObjectiveSnapshot } from "@axiarch/protocol";
import { GameSimulation } from "./simulation.js";
import { runHeadlessMatch } from "./headless.js";

describe("release-boundary command validation", () => {
  it("rejects malformed and prototype-named JSON without throwing or mutating unsafely", () => {
    const simulation = new GameSimulation({ seed: 91 });
    const envelope = { version: 1, playerId: 1, executeTick: 1, sequence: 1 };
    const cyclic: Record<string, unknown> = {
      ...envelope,
      kind: "move",
      entityIds: [2],
      target: { x: 2, y: 2 },
    };
    cyclic.extra = cyclic;
    const malformed: unknown[] = [
      null,
      7,
      { ...envelope, kind: "move", entityIds: [2] },
      { ...envelope, kind: "move", entityIds: [2], target: { x: 2, y: 2 }, queue: "yes" },
      { ...envelope, kind: "setRally", buildingId: 1, position: null },
      { ...envelope, kind: "train", buildingId: 1, unitType: "toString" },
      { ...envelope, kind: "train", buildingId: 1, unitType: "constructor" },
      { ...envelope, kind: "train", buildingId: 1, unitType: "worker", count: 1.5 },
      {
        ...envelope,
        kind: "build",
        workerIds: [2],
        buildingType: "__proto__",
        position: { x: 3, y: 3 },
      },
      { ...envelope, kind: "cancelQueue", buildingId: 1, queueIndex: -1 },
      { ...envelope, kind: "attack", entityIds: [2], targetId: Number.POSITIVE_INFINITY },
      cyclic,
      {
        ...envelope,
        kind: "move",
        entityIds: [2],
        target: { x: 2, y: 2 },
        extra: 1n,
      },
      Object.create({ ...envelope, kind: "move", entityIds: [2], target: { x: 2, y: 2 } }),
    ];

    for (const candidate of malformed) {
      expect(() => simulation.enqueueCommand(candidate as Command)).not.toThrow();
      expect(simulation.enqueueCommand(candidate as Command)).toEqual({
        accepted: false,
        reason: "malformed",
      });
    }
    expect(() => simulation.advance(2)).not.toThrow();
    expect(simulation.assertInvariants().tick).toBe(2);
  });
});

describe("fog-safe objectives", () => {
  it("announces nexus positions without leaking unseen control or contest state", () => {
    const simulation = new GameSimulation({
      seed: 404,
      players: [
        { id: 1, name: "Observer", controller: "human" },
        { id: 2, name: "Hidden mover", controller: "human" },
      ],
      victoryRoutes: ["convergence"],
    });
    const omniscient = simulation.getSnapshot(undefined, true);
    const objective = omniscient.objectives[0];
    const scout = omniscient.entities.find(
      (entity): entity is Extract<EntitySnapshot, { category: "unit" }> =>
        entity.category === "unit" && entity.ownerId === 2 && entity.unitType === "scout",
    );
    expect(objective).toBeDefined();
    expect(scout).toBeDefined();
    if (objective === undefined || scout === undefined) return;

    expect(
      simulation.issueCommand(2, {
        kind: "move",
        entityIds: [scout.id],
        target: { ...objective.position },
      }).accepted,
    ).toBe(true);
    simulation.advance(1_500);

    const controlled = simulation
      .getSnapshot(undefined, true)
      .objectives.find((candidate) => candidate.id === objective.id);
    expect(controlled?.controllerId).toBe(2);
    const filtered = simulation
      .getSnapshot(1, false)
      .objectives.find((candidate) => candidate.id === objective.id) as
      WorldObjectiveSnapshot | undefined;
    expect(filtered?.position).toEqual(objective.position);
    expect(filtered?.visible).toBe(false);
    expect(filtered?.controllerId).toBeUndefined();
    expect(filtered?.contested).toBeUndefined();
  });
});

describe("causal-law secrecy", () => {
  it("uses stable family slots without serializing undiscovered semantic law IDs", () => {
    const simulation = new GameSimulation({ seed: 515 });
    const omniscient = simulation.getSnapshot(undefined, true);
    const perspective = simulation.getSnapshot(1, false);
    const semanticIds = omniscient.laws.map((law) => law.id);
    const serializedPerspective = JSON.stringify(perspective);

    expect(perspective.laws.map((law) => law.id)).toEqual([
      "law-slot-material",
      "law-slot-weather",
      "law-slot-ecology",
    ]);
    expect(perspective.laws.every((law) => law.revealedId === undefined)).toBe(true);
    for (const semanticId of semanticIds) {
      expect(serializedPerspective).not.toContain(semanticId);
    }
  });
});

describe("victory and population regressions", () => {
  it("resolves the canonical conquest-only seed through legitimate scouting and siege", () => {
    const result = runHeadlessMatch(
      { seed: 2, maxTicks: 12_000, victoryRoutes: ["conquest"] },
      { invariantInterval: 200 },
    );
    expect(result.route).toBe("conquest");
    expect(result.winnerId).toBeDefined();
    expect(result.ticks).toBeLessThan(12_000);
    expect(result.terminalReason).toContain("command seat");
  }, 15_000);

  it("permits a temporary over-cap population after capacity destruction", () => {
    const simulation = new GameSimulation({ seed: 808 });
    const save = simulation.serialize();
    const state = save.state as unknown as {
      entities: Array<{ category: string; ownerId: number; buildingType?: string }>;
    };
    state.entities = state.entities.filter(
      (entity) =>
        !(
          entity.category === "building" &&
          entity.ownerId === 1 &&
          entity.buildingType === "citadel"
        ),
    );
    expect(() => GameSimulation.fromSerialized(save)).not.toThrow();
  });
});
