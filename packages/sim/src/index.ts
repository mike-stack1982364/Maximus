export { GameSimulation, type InvariantReport, type SimulationOptions } from "./simulation.js";
export {
  replayMatch,
  runHeadlessMatch,
  type HeadlessOptions,
  type ReplayVerification,
} from "./headless.js";
export {
  BUILDING_DEFINITIONS,
  CAUSAL_LAWS,
  EPOCH_COSTS,
  EPOCH_RESEARCH_TICKS,
  TERRAIN_DEFINITIONS,
  UNIT_DEFINITIONS,
  type BuildingDefinition,
  type CausalLawDefinition,
  type TerrainDefinition,
  type UnitDefinition,
} from "./content.js";
export {
  chebyshevDistance,
  generateFairWorld,
  inBounds,
  manhattanDistance,
  tileIndex,
  type GeneratedWorld,
} from "./map.js";
export { coordinateHash, DeterministicRng, normalizeSeed } from "./prng.js";
export { canonicalStringify, hashDeterministic } from "./hash.js";
export { compareOrdinal, periodicScale } from "./math.js";

/** Re-exporting contracts makes @axiarch/sim sufficient for simple clients. */
export * from "@axiarch/protocol";
