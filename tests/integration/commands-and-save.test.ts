import { describe, expect, it } from "vitest";
import type { Command, GameConfig } from "@axiarch/protocol";
import { GameSimulation, UNIT_DEFINITIONS } from "@axiarch/sim";

const HUMAN_CONFIG: GameConfig = {
  seed: 8_675_309,
  mapWidth: 48,
  mapHeight: 36,
  maxTicks: 6_000,
  players: [
    { id: 1, name: "One", controller: "human", team: 1 },
    { id: 2, name: "Two", controller: "human", team: 2 },
  ],
  victoryRoutes: ["conquest"],
};

describe("command protocol and persistence", () => {
  it("orders, validates and rejects transport envelopes deterministically", () => {
    const simulation = new GameSimulation(HUMAN_CONFIG);
    const worker = simulation
      .getSnapshot(1)
      .entities.find(
        (entity) =>
          entity.category === "unit" && entity.ownerId === 1 && entity.unitType === "worker",
      );
    expect(worker).toBeDefined();
    if (worker?.category !== "unit") return;

    const move = simulation.createCommand(1, {
      kind: "move",
      entityIds: [worker.id],
      target: { x: worker.position.x + 2, y: worker.position.y },
    });
    expect(simulation.enqueueCommand(move)).toEqual({
      accepted: true,
      scheduledTick: 1,
    });
    expect(simulation.enqueueCommand(move)).toEqual({
      accepted: false,
      reason: "stale-sequence",
    });

    const wrongPlayer = simulation.createCommand(999, {
      kind: "move",
      entityIds: [worker.id],
      target: worker.position,
    });
    expect(simulation.enqueueCommand(wrongPlayer)).toEqual({
      accepted: false,
      reason: "invalid-player",
    });

    const invalidTick = simulation.createCommand(
      1,
      { kind: "move", entityIds: [worker.id], target: worker.position },
      simulation.tick,
    );
    expect(simulation.enqueueCommand(invalidTick)).toEqual({
      accepted: false,
      reason: "invalid-tick",
    });

    expect(simulation.enqueueCommand({} as Command)).toEqual({
      accepted: false,
      reason: "malformed",
    });
    simulation.step(1);
    expect(simulation.assertInvariants().tick).toBe(1);
  });

  it("conserves production cost through start and cancellation", () => {
    const simulation = new GameSimulation({ ...HUMAN_CONFIG, seed: 41 });
    const before = simulation.getSnapshot(1);
    const playerBefore = before.players.find((player) => player.id === 1);
    const citadel = before.entities.find(
      (entity) =>
        entity.category === "building" && entity.ownerId === 1 && entity.buildingType === "citadel",
    );
    expect(playerBefore).toBeDefined();
    expect(citadel).toBeDefined();
    if (playerBefore === undefined || citadel?.category !== "building") return;

    expect(
      simulation.issueCommand(1, {
        kind: "train",
        buildingId: citadel.id,
        unitType: "worker",
      }).accepted,
    ).toBe(true);
    simulation.step(1);
    const afterStart = simulation.getSnapshot(1);
    const resourcesAfterStart = afterStart.players.find((player) => player.id === 1)?.resources;
    expect(resourcesAfterStart?.provisions).toBe(
      playerBefore.resources.provisions - UNIT_DEFINITIONS.worker.cost.provisions,
    );

    expect(
      simulation.issueCommand(1, {
        kind: "cancelQueue",
        buildingId: citadel.id,
        queueIndex: 0,
      }).accepted,
    ).toBe(true);
    simulation.step(1);
    const afterCancel = simulation.getSnapshot(1);
    const cancelledCitadel = afterCancel.entities.find((entity) => entity.id === citadel.id);
    const resourcesAfterCancel = afterCancel.players.find((player) => player.id === 1)?.resources;
    expect(cancelledCitadel?.category === "building" ? cancelledCitadel.queue : undefined).toEqual(
      [],
    );
    expect(resourcesAfterCancel?.provisions).toBe(
      (resourcesAfterStart?.provisions ?? 0) +
        Math.trunc((UNIT_DEFINITIONS.worker.cost.provisions * 75) / 100),
    );
    simulation.assertInvariants();
  });

  it("preserves scheduled commands across save/restore", () => {
    const original = new GameSimulation({ ...HUMAN_CONFIG, seed: 123 });
    const worker = original
      .getSnapshot(1)
      .entities.find(
        (entity) =>
          entity.category === "unit" && entity.ownerId === 1 && entity.unitType === "worker",
      );
    if (worker?.category !== "unit") throw new Error("Expected initial worker");
    const accepted = original.issueCommand(
      1,
      {
        kind: "move",
        entityIds: [worker.id],
        target: { x: worker.position.x + 4, y: worker.position.y },
      },
      50,
    );
    expect(accepted.accepted).toBe(true);
    const restored = GameSimulation.fromSerialized(original.serialize());

    original.step(100);
    restored.step(25);
    restored.step(75);
    expect(restored.getStateHash()).toBe(original.getStateHash());
    expect(restored.getSnapshot()).toEqual(original.getSnapshot());
  });
});
