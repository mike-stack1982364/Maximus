import { describe, expect, it } from "vitest";
import type { ResourceKind, Vec2 } from "@axiarch/protocol";
import { TERRAIN_DEFINITIONS, generateFairWorld, inBounds, tileIndex } from "@axiarch/sim";

const WIDTH = 64;
const HEIGHT = 48;
const KINDS: readonly ResourceKind[] = ["provisions", "timber", "ore", "insight"];

describe("competitive map corpus", () => {
  it("is byte-for-byte reproducible for the same seed", () => {
    for (const seed of [1, 2, 31, 65_535, -1, 0x7fff_ffff]) {
      expect(generateFairWorld(seed, WIDTH, HEIGHT, 2)).toEqual(
        generateFairWorld(seed, WIDTH, HEIGHT, 2),
      );
    }
  });

  it("preserves rotational terrain parity and valid entity-free map data", () => {
    for (let seed = 1; seed <= 32; seed += 1) {
      const world = generateFairWorld(seed, WIDTH, HEIGHT, 2);
      expect(world.tiles).toHaveLength(WIDTH * HEIGHT);
      expect(world.spawns).toHaveLength(2);
      expect(new Set(world.nodes.map((node) => node.id)).size).toBe(world.nodes.length);

      const rotationalParity = world.tiles.every((tile, index) => {
        const x = index % WIDTH;
        const y = Math.trunc(index / WIDTH);
        const mirror = world.tiles[tileIndex({ x: WIDTH - 1 - x, y: HEIGHT - 1 - y }, WIDTH)];
        return (
          mirror !== undefined &&
          tile.terrain === mirror.terrain &&
          tile.elevation === mirror.elevation
        );
      });
      expect(rotationalParity).toBe(true);

      for (const node of world.nodes) {
        expect(inBounds(node.position, WIDTH, HEIGHT)).toBe(true);
        expect(Number.isInteger(node.remaining)).toBe(true);
        expect(node.remaining).toBeGreaterThan(0);
        expect(node.remaining).toBeLessThanOrEqual(node.maximum);
        const tile = world.tiles[tileIndex(node.position, WIDTH)];
        expect(tile).toBeDefined();
        expect(tile === undefined ? false : TERRAIN_DEFINITIONS[tile.terrain].passable).toBe(true);
      }
    }
  });

  it("gives both starts traversable access to every required resource class", () => {
    for (let seed = 100; seed < 140; seed += 1) {
      const world = generateFairWorld(seed, WIDTH, HEIGHT, 2);
      for (const spawn of world.spawns) {
        const reachable = floodFill(spawn, world.tiles, WIDTH, HEIGHT);
        for (const kind of KINDS) {
          expect(
            world.nodes.some(
              (node) => node.kind === kind && reachable.has(positionKey(node.position)),
            ),
          ).toBe(true);
        }
      }
    }
  });

  it("provides a sustainable guaranteed local package to each start", () => {
    const minimumLocal: Readonly<Record<ResourceKind, number>> = {
      provisions: 3_500,
      timber: 4_000,
      ore: 1_500,
      insight: 1_200,
    };
    for (let seed = 200; seed < 224; seed += 1) {
      const world = generateFairWorld(seed, WIDTH, HEIGHT, 2);
      for (const spawn of world.spawns) {
        for (const kind of KINDS) {
          const local = world.nodes
            .filter((node) => node.kind === kind && chebyshev(node.position, spawn) <= 8)
            .reduce((sum, node) => sum + node.maximum, 0);
          expect(local).toBeGreaterThanOrEqual(minimumLocal[kind]);
        }
      }
    }
  });
});

function floodFill(
  start: Vec2,
  tiles: ReturnType<typeof generateFairWorld>["tiles"],
  width: number,
  height: number,
): Set<string> {
  const visited = new Set<string>();
  const queue: Vec2[] = [{ ...start }];
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const point = queue[cursor];
    if (point === undefined) continue;
    const key = positionKey(point);
    if (visited.has(key) || !inBounds(point, width, height)) continue;
    const tile = tiles[tileIndex(point, width)];
    if (tile === undefined || !TERRAIN_DEFINITIONS[tile.terrain].passable) continue;
    visited.add(key);
    queue.push(
      { x: point.x + 1, y: point.y },
      { x: point.x - 1, y: point.y },
      { x: point.x, y: point.y + 1 },
      { x: point.x, y: point.y - 1 },
    );
  }
  return visited;
}

function positionKey(position: Vec2): string {
  return `${position.x},${position.y}`;
}

function chebyshev(left: Vec2, right: Vec2): number {
  return Math.max(Math.abs(left.x - right.x), Math.abs(left.y - right.y));
}
