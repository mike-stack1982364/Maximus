import type {
  AtlasEvidenceSnapshot,
  AIDoctrine,
  BuildingType,
  Command,
  CommandIntent,
  Epoch,
  FormationType,
  GameConfig,
  PlayerId,
  ResourceKind,
  ResourceStockpile,
  TerrainType,
  UnitOrderSnapshot,
  UnitType,
  Vec2,
  VictoryRoute,
  WeatherType,
} from "@axiarch/protocol";

export interface TileState {
  terrain: TerrainType;
  elevation: number;
}

export interface ResourceNodeState {
  id: number;
  kind: ResourceKind;
  position: Vec2;
  remaining: number;
  maximum: number;
  regeneration: number;
  regenerationProgress: number;
}

export interface UnitState {
  category: "unit";
  id: number;
  ownerId: PlayerId;
  unitType: UnitType;
  position: Vec2;
  hp: number;
  formation: FormationType;
  cohesion: number;
  supplied: boolean;
  order: UnitOrderSnapshot;
  queuedOrders: UnitOrderSnapshot[];
  movementProgress: number;
  attackCooldown: number;
  gatherProgress: number;
}

export interface ProductionItemState {
  kind: "unit" | "epoch";
  unitType?: UnitType;
  progress: number;
  required: number;
  targetEpoch?: Epoch;
  paid: ResourceStockpile;
}

export interface BuildingState {
  category: "building";
  id: number;
  ownerId: PlayerId;
  buildingType: BuildingType;
  position: Vec2;
  hp: number;
  construction: number;
  queue: ProductionItemState[];
  rallyPoint: Vec2;
}

export type EntityState = UnitState | BuildingState;

export interface RememberedEnemy {
  id: number;
  category: "unit" | "building";
  buildingType?: BuildingType;
  unitType?: UnitType;
  position: Vec2;
  tick: number;
  strength: number;
}

export interface AIState {
  nextThinkTick: number;
  sequence: number;
  phase: "opening" | "develop" | "pressure" | "endgame";
  doctrine: AIDoctrine;
  rememberedEnemies: RememberedEnemy[];
  scoutTarget: Vec2;
  attackTarget?: Vec2;
}

export interface PlayerState {
  id: PlayerId;
  name: string;
  controller: "human" | "ai";
  color: number;
  team: number;
  resources: ResourceStockpile;
  epoch: Epoch;
  eliminated: boolean;
  convergenceTicks: number;
  horizonTicks: number;
  evidence: Record<string, number>;
  atlas: AtlasEvidenceSnapshot[];
  visible: number[];
  explored: number[];
  observedResources: Record<string, number>;
  lastSequence: number;
  ai?: AIState;
}

export interface SelectedLawState {
  id: string;
  family: "material" | "weather" | "ecology";
}

export interface WeatherState {
  type: WeatherType;
  cycle: number;
  ticksRemaining: number;
  forecast: WeatherType;
}

export interface VictoryState {
  ended: boolean;
  winnerId?: PlayerId;
  route?: VictoryRoute | "elimination" | "draw";
  endedTick?: number;
  message?: string;
}

export interface NormalizedConfig {
  seed: number;
  mapWidth: number;
  mapHeight: number;
  players: Array<{
    id: number;
    name: string;
    controller: "human" | "ai";
    doctrine: AIDoctrine;
    color: number;
    team: number;
  }>;
  maxTicks: number;
  victoryRoutes: VictoryRoute[];
}

export interface SimulationState {
  config: NormalizedConfig;
  originalConfig: GameConfig;
  tick: number;
  rngState: number;
  nextEntityId: number;
  nextNodeId: number;
  tiles: TileState[];
  nodes: ResourceNodeState[];
  entities: EntityState[];
  players: PlayerState[];
  laws: SelectedLawState[];
  weather: WeatherState;
  victory: VictoryState;
  pendingCommands: Command[];
  replayCommands: Command[];
}

export interface AICommandProposal {
  playerId: PlayerId;
  intent: CommandIntent;
}
