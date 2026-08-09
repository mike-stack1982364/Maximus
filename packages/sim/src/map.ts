import type { ResourceKind, TerrainType, Vec2 } from "@axiarch/protocol";
import { TERRAIN_DEFINITIONS } from "./content.js";
import { coordinateHash, normalizeSeed } from "./prng.js";
import type { ResourceNodeState, TileState } from "./state.js";

export interface GeneratedWorld {
  tiles: TileState[];
  nodes: ResourceNodeState[];
  spawns: Vec2[];
  nextNodeId: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, Math.trunc(value)));

export function tileIndex(position: Vec2, width: number): number {
  return position.y * width + position.x;
}

export function inBounds(position: Vec2, width: number, height: number): boolean {
  return position.x >= 0 && position.y >= 0 && position.x < width && position.y < height;
}

export function chebyshevDistance(a: Vec2, b: Vec2): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export function manhattanDistance(a: Vec2, b: Vec2): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function generateFairWorld(
  seedInput: number,
  widthInput: number,
  heightInput: number,
  playerCount: number,
): GeneratedWorld {
  const seed = normalizeSeed(seedInput);
  const width = clamp(widthInput, 32, 80);
  const height = clamp(heightInput, 24, 60);
  const count = clamp(playerCount, 2, 4);
  const tiles: TileState[] = [];

  // Rotationally paired coordinate noise gives exact two-player macro fairness.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const mirrorX = width - 1 - x;
      const mirrorY = height - 1 - y;
      const canonicalX = Math.min(x, mirrorX);
      const canonicalY = x < mirrorX ? y : mirrorY;
      const coarse =
        coordinateHash(seed, Math.trunc(canonicalX / 3), Math.trunc(canonicalY / 3), 17) % 1000;
      const fine = coordinateHash(seed, canonicalX, canonicalY, 29) % 1000;
      const value = Math.trunc((coarse * 4 + fine) / 5);
      let terrain: TerrainType = "grass";
      if (value < 38) terrain = "water";
      else if (value < 145) terrain = "marsh";
      else if (value < 315) terrain = "forest";
      else if (value < 435) terrain = "highland";
      else if (value < 475) terrain = "geothermal";
      tiles.push({ terrain, elevation: terrain === "highland" ? 2 : terrain === "water" ? 0 : 1 });
    }
  }

  const spawns = makeSpawns(width, height, count);
  for (const spawn of spawns) clearDisc(tiles, width, height, spawn, 4, "grass");
  // Every start has a guaranteed traversable two-tile route to the central objective.
  const center = { x: Math.trunc(width / 2), y: Math.trunc(height / 2) };
  for (const spawn of spawns) carveRoute(tiles, width, height, spawn, center);
  clearDisc(tiles, width, height, center, 3, "highland");

  const nodes: ResourceNodeState[] = [];
  let nextNodeId = 1;
  const used = new Set<string>();
  const addNode = (
    kind: ResourceKind,
    position: Vec2,
    maximum: number,
    regeneration: number,
  ): void => {
    const x = clamp(position.x, 1, width - 2);
    const y = clamp(position.y, 1, height - 2);
    const key = `${x},${y}`;
    if (used.has(key)) return;
    used.add(key);
    const terrain = terrainForResource(kind);
    const index = tileIndex({ x, y }, width);
    const tile = tiles[index];
    if (tile !== undefined) {
      tile.terrain = terrain;
      tile.elevation = terrain === "highland" ? 2 : 1;
    }
    nodes.push({
      id: nextNodeId,
      kind,
      position: { x, y },
      remaining: maximum,
      maximum,
      regeneration,
      regenerationProgress: 0,
    });
    nextNodeId += 1;
  };
  const addFairNode = (
    kind: ResourceKind,
    position: Vec2,
    maximum: number,
    regeneration: number,
  ): void => {
    addNode(kind, position, maximum, regeneration);
    if (count === 2) {
      addNode(
        kind,
        { x: width - 1 - position.x, y: height - 1 - position.y },
        maximum,
        regeneration,
      );
    }
  };

  // Identical local packages, rotated with each spawn direction.
  const localSpawns = count === 2 ? spawns.slice(0, 1) : spawns;
  for (let index = 0; index < localSpawns.length; index += 1) {
    const spawn = localSpawns[index];
    if (spawn === undefined) continue;
    const towardCenterX = Math.sign(center.x - spawn.x) || 1;
    const towardCenterY = Math.sign(center.y - spawn.y);
    const perpendicular = { x: -towardCenterY, y: towardCenterX };
    const localAdd = count === 2 ? addFairNode : addNode;
    localAdd(
      "provisions",
      offset(
        spawn,
        towardCenterX * 3 + perpendicular.x * 2,
        towardCenterY * 3 + perpendicular.y * 2,
      ),
      2_200,
      4,
    );
    localAdd(
      "provisions",
      offset(
        spawn,
        towardCenterX * 4 - perpendicular.x * 2,
        towardCenterY * 4 - perpendicular.y * 2,
      ),
      1_700,
      4,
    );
    localAdd(
      "timber",
      offset(
        spawn,
        towardCenterX * 2 + perpendicular.x * 4,
        towardCenterY * 2 + perpendicular.y * 4,
      ),
      2_500,
      2,
    );
    localAdd(
      "timber",
      offset(
        spawn,
        towardCenterX * 3 - perpendicular.x * 4,
        towardCenterY * 3 - perpendicular.y * 4,
      ),
      2_500,
      2,
    );
    localAdd(
      "ore",
      offset(
        spawn,
        towardCenterX * 6 + perpendicular.x * 2,
        towardCenterY * 6 + perpendicular.y * 2,
      ),
      1_900,
      0,
    );
    localAdd(
      "insight",
      offset(
        spawn,
        towardCenterX * 6 - perpendicular.x * 2,
        towardCenterY * 6 - perpendicular.y * 2,
      ),
      1_500,
      2,
    );
  }

  // Contested central wealth makes expansion strategically meaningful.
  addFairNode("insight", { x: center.x, y: center.y - 2 }, 2_600, 2);
  addFairNode("ore", { x: center.x, y: center.y + 2 }, 3_100, 0);
  addFairNode("provisions", { x: center.x - 3, y: center.y }, 2_800, 3);
  addFairNode("timber", { x: center.x + 3, y: center.y }, 3_000, 2);

  // Sparse neutral deposits fill strategic dead zones without affecting start parity.
  for (let y = 6; y < height - 5; y += 7) {
    for (let x = 6; x < width - 5; x += 9) {
      const value = coordinateHash(seed, x, y, 71) % 4;
      const kind: ResourceKind =
        value === 0 ? "provisions" : value === 1 ? "timber" : value === 2 ? "ore" : "insight";
      addFairNode(kind, { x, y }, kind === "ore" ? 1_400 : 1_200, kind === "ore" ? 0 : 1);
    }
  }

  if (count === 2) {
    // Resource painting and route carving must preserve the same rotational
    // contract as the base noise, including on even-sized maps.
    for (let index = 0; index < tiles.length; index += 1) {
      const mirror = tiles.length - 1 - index;
      if (index >= mirror) break;
      const source = tiles[index];
      if (source !== undefined) tiles[mirror] = { ...source };
    }
  }

  return { tiles, nodes: nodes.sort((a, b) => a.id - b.id), spawns, nextNodeId };
}

function makeSpawns(width: number, height: number, count: number): Vec2[] {
  if (count === 2) {
    const first = { x: 6, y: Math.trunc((height - 1) / 2) };
    return [first, { x: width - 1 - first.x, y: height - 1 - first.y }];
  }
  if (count === 3) {
    return [
      { x: Math.trunc(width / 2), y: 5 },
      { x: 6, y: height - 6 },
      { x: width - 7, y: height - 6 },
    ];
  }
  return [
    { x: 6, y: 5 },
    { x: width - 7, y: 5 },
    { x: width - 7, y: height - 6 },
    { x: 6, y: height - 6 },
  ];
}

function clearDisc(
  tiles: TileState[],
  width: number,
  height: number,
  center: Vec2,
  radius: number,
  terrain: TerrainType,
): void {
  for (let y = center.y - radius; y <= center.y + radius; y += 1) {
    for (let x = center.x - radius; x <= center.x + radius; x += 1) {
      if (!inBounds({ x, y }, width, height) || chebyshevDistance({ x, y }, center) > radius)
        continue;
      const tile = tiles[tileIndex({ x, y }, width)];
      if (tile !== undefined) {
        tile.terrain = terrain;
        tile.elevation = terrain === "highland" ? 2 : 1;
      }
    }
  }
}

function carveRoute(tiles: TileState[], width: number, height: number, from: Vec2, to: Vec2): void {
  let x = from.x;
  let y = from.y;
  while (x !== to.x) {
    x += Math.sign(to.x - x);
    carvePoint(tiles, width, height, { x, y });
    carvePoint(tiles, width, height, { x, y: y + 1 });
  }
  while (y !== to.y) {
    y += Math.sign(to.y - y);
    carvePoint(tiles, width, height, { x, y });
    carvePoint(tiles, width, height, { x: x + 1, y });
  }
}

function carvePoint(tiles: TileState[], width: number, height: number, position: Vec2): void {
  if (!inBounds(position, width, height)) return;
  const tile = tiles[tileIndex(position, width)];
  if (tile !== undefined && !TERRAIN_DEFINITIONS[tile.terrain].passable) {
    tile.terrain = "grass";
    tile.elevation = 1;
  }
}

function offset(position: Vec2, x: number, y: number): Vec2 {
  return { x: position.x + x, y: position.y + y };
}

function terrainForResource(kind: ResourceKind): TerrainType {
  if (kind === "timber") return "forest";
  if (kind === "ore") return "highland";
  if (kind === "insight") return "geothermal";
  return "grass";
}
