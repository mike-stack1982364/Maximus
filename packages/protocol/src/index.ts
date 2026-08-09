/** Wire contracts shared by every Axiarch runtime. Keep this module data-only. */

export const PROTOCOL_VERSION = 1 as const;
export const TICKS_PER_SECOND = 20 as const;

export type ProtocolVersion = typeof PROTOCOL_VERSION;
export type PlayerId = number;
export type EntityId = number;
export type NodeId = number;
export type TileIndex = number;

export interface Vec2 {
  /** Integer tile x-coordinate. */
  x: number;
  /** Integer tile y-coordinate. */
  y: number;
}

export type TerrainType =
  "unknown" | "grass" | "forest" | "highland" | "marsh" | "water" | "geothermal";

export type ResourceKind = "provisions" | "timber" | "ore" | "insight";

export interface ResourceStockpile {
  provisions: number;
  timber: number;
  ore: number;
  insight: number;
}

export type UnitType = "worker" | "scout" | "line" | "guard" | "skirmisher" | "rider" | "siege";

export type CombatRole = Exclude<UnitType, "worker">;

export type BuildingType =
  | "citadel"
  | "dwelling"
  | "storehouse"
  | "barracks"
  | "range"
  | "stable"
  | "workshop"
  | "watchtower"
  | "atlas"
  | "beacon";

export type FormationType = "line" | "loose" | "wedge" | "hold";
export type Epoch = 1 | 2 | 3 | 4;
export type WeatherType = "clear" | "rain" | "mist" | "gale" | "heat";
export type LawFamily = "material" | "weather" | "ecology";
export type VictoryRoute = "conquest" | "convergence" | "horizon";
export type AIDoctrine = "adaptive" | "raider" | "fortress" | "investigator" | "expansionist";

export interface PlayerSetup {
  id: PlayerId;
  name: string;
  /** AI is deterministic and receives a player-filtered observation only. */
  controller: "human" | "ai";
  doctrine?: AIDoctrine;
  color?: number;
  team?: number;
}

export interface GameConfig {
  /** Any signed/unsigned integer; normalized to uint32 by the simulation. */
  seed: number;
  mapWidth?: number;
  mapHeight?: number;
  players?: PlayerSetup[];
  /** Safety draw cap. Defaults to 20 minutes of simulation time. */
  maxTicks?: number;
  /** Enables the three non-conquest routes. Defaults to all. */
  victoryRoutes?: VictoryRoute[];
}

export interface CommandEnvelope {
  version: ProtocolVersion;
  playerId: PlayerId;
  /** Fixed simulation tick on which the command is applied. */
  executeTick: number;
  /** Monotonic per-player sequence used as a deterministic tie-breaker. */
  sequence: number;
}

export type CommandIntent =
  | { kind: "move"; entityIds: EntityId[]; target: Vec2; queue?: boolean }
  | { kind: "attack"; entityIds: EntityId[]; targetId: EntityId; queue?: boolean }
  | { kind: "gather"; entityIds: EntityId[]; nodeId: NodeId; queue?: boolean }
  | {
      kind: "build";
      workerIds: EntityId[];
      buildingType: BuildingType;
      position: Vec2;
    }
  | { kind: "train"; buildingId: EntityId; unitType: UnitType; count?: number }
  | { kind: "advanceEpoch"; buildingId: EntityId }
  | { kind: "setFormation"; entityIds: EntityId[]; formation: FormationType }
  | { kind: "setRally"; buildingId: EntityId; position: Vec2 }
  | { kind: "cancelQueue"; buildingId: EntityId; queueIndex?: number };

export type Command = CommandEnvelope & CommandIntent;

export interface CommandResult {
  accepted: boolean;
  reason?: "invalid-player" | "invalid-tick" | "stale-sequence" | "malformed" | "match-ended";
  scheduledTick?: number;
}

export type UnitOrderSnapshot =
  | { kind: "idle" }
  | { kind: "move"; target: Vec2 }
  | { kind: "attack"; targetId: EntityId }
  | { kind: "gather"; nodeId: NodeId }
  | { kind: "build"; buildingId: EntityId };

export interface QueueItemSnapshot {
  kind: "unit" | "epoch";
  unitType?: UnitType;
  progress: number;
  required: number;
}

export interface UnitSnapshot {
  category: "unit";
  id: EntityId;
  ownerId: PlayerId;
  unitType: UnitType;
  position: Vec2;
  hp: number;
  maxHp: number;
  attack: number;
  armor: number;
  speed: number;
  vision: number;
  formation: FormationType;
  cohesion: number;
  supplied: boolean;
  order: UnitOrderSnapshot;
  visible: boolean;
}

export interface BuildingSnapshot {
  category: "building";
  id: EntityId;
  ownerId: PlayerId;
  buildingType: BuildingType;
  position: Vec2;
  hp: number;
  maxHp: number;
  construction: number;
  queue: QueueItemSnapshot[];
  rallyPoint: Vec2;
  visible: boolean;
}

export type EntitySnapshot = UnitSnapshot | BuildingSnapshot;

export interface TerrainSnapshot {
  index: TileIndex;
  position: Vec2;
  terrain: TerrainType;
  elevation: number;
  movementCost: number;
  passable: boolean;
  explored: boolean;
  visible: boolean;
}

export interface ResourceNodeSnapshot {
  id: NodeId;
  kind: ResourceKind;
  position: Vec2;
  remaining: number;
  maximum: number;
  visible: boolean;
}

export interface PlayerSnapshot {
  id: PlayerId;
  name: string;
  controller: "human" | "ai";
  doctrine?: AIDoctrine;
  color: number;
  team: number;
  resources: ResourceStockpile;
  epoch: Epoch;
  population: number;
  populationCap: number;
  score: number;
  eliminated: boolean;
  convergenceTicks: number;
  horizonTicks: number;
  discoveries: number;
}

export interface WeatherSnapshot {
  type: WeatherType;
  cycle: number;
  ticksRemaining: number;
  forecast: WeatherType;
  forecastConfidence: number;
}

export interface CausalLawSnapshot {
  /** Stable public slot identity. Perspective snapshots do not encode the selected variant here. */
  id: string;
  /** Semantic content identity, exposed only after this perspective verifies the law. */
  revealedId?: string;
  family: LawFamily;
  /** Hidden laws expose only a terse sensory hint, never the numeric payload. */
  title: string;
  hint: string;
  discovered: boolean;
  evidence: number;
  evidenceRequired: number;
  effect?: string;
}

export interface AtlasEvidenceSnapshot {
  tick: number;
  lawId: string;
  family: LawFamily;
  observation: string;
  strength: number;
  position?: Vec2;
}

export interface VictorySnapshot {
  ended: boolean;
  winnerId?: PlayerId;
  route?: VictoryRoute | "elimination" | "draw";
  endedTick?: number;
  message?: string;
}

export interface WorldObjectiveSnapshot {
  id: number;
  position: Vec2;
  /** Control state is present only while the nexus is inside this perspective's vision. */
  visible: boolean;
  controllerId?: PlayerId;
  contested?: boolean;
  progress: number;
  requiredTicks: number;
}

export interface GameSnapshot {
  version: ProtocolVersion;
  tick: number;
  seed: number;
  width: number;
  height: number;
  ticksPerSecond: typeof TICKS_PER_SECOND;
  victoryRoutes: VictoryRoute[];
  terrain: TerrainSnapshot[];
  entities: EntitySnapshot[];
  resourceNodes: ResourceNodeSnapshot[];
  players: PlayerSnapshot[];
  weather: WeatherSnapshot;
  laws: CausalLawSnapshot[];
  atlas: AtlasEvidenceSnapshot[];
  objectives: WorldObjectiveSnapshot[];
  victory: VictorySnapshot;
  stateHash: string;
}

export interface ReplayFile {
  version: ProtocolVersion;
  config: GameConfig;
  commands: Command[];
  finalTick: number;
  finalHash: string;
}

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface SerializedSimulation {
  version: ProtocolVersion;
  /** Internal data is explicitly JSON-safe and validated on restore. */
  state: { [key: string]: JsonValue };
}

export interface HeadlessPlayerResult {
  playerId: PlayerId;
  score: number;
  epoch: Epoch;
  population: number;
  eliminated: boolean;
  resources: ResourceStockpile;
  doctrine?: AIDoctrine;
}

export interface HeadlessMatchResult {
  seed: number;
  ticks: number;
  seconds: number;
  winnerId?: PlayerId;
  route: VictoryRoute | "elimination" | "draw";
  finalHash: string;
  invariantChecks: number;
  commands: number;
  players: HeadlessPlayerResult[];
  selectedLaws: Array<{ id: string; family: LawFamily }>;
  doctrines: Array<{ playerId: PlayerId; doctrine: AIDoctrine }>;
  terminalReason: string;
  map: { width: number; height: number };
  resourceNodes: { remaining: number; maximum: number };
}

export type WorkerRequest =
  | { type: "start"; requestId: number; config: GameConfig; perspectivePlayerId?: PlayerId }
  | {
      type: "command";
      requestId: number;
      playerId: PlayerId;
      intent: CommandIntent;
      executeTick?: number;
    }
  | { type: "advance"; requestId: number; ticks?: number }
  | { type: "pause"; paused: boolean }
  | { type: "speed"; multiplier: 0.5 | 0.75 | 1 | 1.5 | 2 | 4 }
  | { type: "snapshot"; requestId: number; omniscient?: boolean }
  | { type: "save"; requestId: number }
  | { type: "replay"; requestId: number }
  | {
      type: "load";
      requestId: number;
      save: SerializedSimulation;
      perspectivePlayerId?: PlayerId;
    };

export type WorkerResponse =
  | { type: "ready"; requestId: number; snapshot: GameSnapshot }
  | { type: "snapshot"; requestId?: number; snapshot: GameSnapshot }
  | { type: "commandResult"; requestId: number; result: CommandResult }
  | {
      type: "saved";
      requestId: number;
      save: SerializedSimulation;
      snapshot: GameSnapshot;
    }
  | { type: "replay"; requestId: number; replay: ReplayFile }
  | { type: "error"; requestId?: number; message: string };
