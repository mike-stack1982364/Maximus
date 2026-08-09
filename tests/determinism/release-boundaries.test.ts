import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { Command } from "@axiarch/protocol";
import { PROTOCOL_VERSION } from "@axiarch/protocol";
import { GameSimulation } from "@axiarch/sim";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

describe("authoritative release boundaries", () => {
  it("does not use locale-sensitive comparison in authoritative source", () => {
    const violations = listFiles("packages/sim/src")
      .filter((filename) => filename.endsWith(".ts"))
      .flatMap((filename) =>
        readFileSync(path.join(ROOT, filename), "utf8")
          .split("\n")
          .flatMap((line, index) =>
            line.includes(".localeCompare(") ? [`${filename}:${index + 1}`] : [],
          ),
      );

    expect(
      violations,
      "Authoritative ordering must use an explicit ordinal comparator, not host locale/ICU data",
    ).toEqual([]);
  });

  it("rejects targeted malformed transport envelopes without throwing", () => {
    const simulation = createHumanSimulation();
    const envelope = {
      version: PROTOCOL_VERSION,
      playerId: 1,
      executeTick: 1,
      sequence: 1,
    };
    const malformed: unknown[] = [
      null,
      undefined,
      {},
      { ...envelope, kind: "move", entityIds: [1] },
      { ...envelope, kind: "move", entityIds: [1], target: null },
      { ...envelope, kind: "move", entityIds: [1], target: { x: 1, y: 1 }, queue: "yes" },
      { ...envelope, kind: "attack", entityIds: [1], targetId: 2, queue: 1 },
      { ...envelope, kind: "gather", entityIds: [1], nodeId: 1, queue: {} },
      {
        ...envelope,
        kind: "build",
        workerIds: [1],
        buildingType: "__proto__",
        position: { x: 1, y: 1 },
      },
      { ...envelope, kind: "train", buildingId: 1, unitType: "constructor" },
      { ...envelope, kind: "train", buildingId: 1, unitType: "worker", count: 1.5 },
      { ...envelope, kind: "setRally", buildingId: 1 },
      { ...envelope, kind: "setRally", buildingId: 1, position: { x: 1 } },
      { ...envelope, kind: "cancelQueue", buildingId: 1, queueIndex: -1 },
      { ...envelope, kind: "cancelQueue", buildingId: 1, queueIndex: 0.5 },
    ];

    for (const payload of malformed) {
      expect(simulation.enqueueCommand(payload as Command)).toEqual({
        accepted: false,
        reason: "malformed",
      });
    }
    expect(simulation.getCommandCount()).toBe(0);
  });

  it("handles arbitrary JSON values as untrusted command input", () => {
    const simulation = createHumanSimulation();
    fc.assert(
      fc.property(fc.jsonValue(), (payload) => {
        const result = simulation.enqueueCommand(payload as unknown as Command);
        expect(typeof result.accepted).toBe("boolean");
        if (!result.accepted) {
          expect([
            "invalid-player",
            "invalid-tick",
            "stale-sequence",
            "malformed",
            "match-ended",
          ]).toContain(result.reason);
        }
      }),
      { numRuns: 1_000 },
    );
  });
});

function createHumanSimulation(): GameSimulation {
  return new GameSimulation({
    seed: 0x5afe_b00c,
    players: [
      { id: 1, name: "Boundary One", controller: "human", team: 1 },
      { id: 2, name: "Boundary Two", controller: "human", team: 2 },
    ],
  });
}

function listFiles(directory: string): string[] {
  return readdirSync(path.join(ROOT, directory), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.posix.join(directory, entry.name);
    return entry.isDirectory() ? listFiles(relative) : [relative];
  });
}
