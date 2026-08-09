export type ResourceKind = "provisions" | "timber" | "ore" | "insight";
export type EntityKind = "unit" | "building" | "resource";
export type EntityOrder = "idle" | "move" | "gather" | "attack" | "build" | "train" | "research";

export interface WorldPoint {
  readonly x: number;
  readonly y: number;
}

export interface MapViewport extends WorldPoint {
  readonly width: number;
  readonly height: number;
}

export interface TerrainView {
  readonly x: number;
  readonly y: number;
  readonly type: string;
  readonly visible: boolean;
  readonly explored: boolean;
  readonly moisture?: number;
  readonly elevation?: number;
}

export interface QueueItemView {
  readonly type: string;
  readonly progress: number;
}

export interface EntityView {
  readonly id: number;
  readonly kind: EntityKind;
  readonly ownerId: number | null;
  readonly type: string;
  readonly position: WorldPoint;
  readonly hp: number;
  readonly maxHp: number;
  readonly visible: boolean;
  readonly explored: boolean;
  readonly order: EntityOrder;
  readonly radius: number;
  readonly amount?: number;
  readonly resourceKind?: ResourceKind;
  readonly carrying?: Partial<Record<ResourceKind, number>>;
  readonly queue?: readonly QueueItemView[];
  readonly formation?: string;
}

export interface PlayerView {
  readonly id: number;
  readonly name: string;
  readonly faction: string;
  readonly epoch: number;
  readonly population: number;
  readonly populationCap: number;
  readonly resources: Readonly<Record<ResourceKind, number>>;
}

export type AtlasConfidence = "unknown" | "observed" | "supported" | "verified";

export interface AtlasEntryView {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly confidence: AtlasConfidence;
  readonly evidence: number;
  readonly evidenceNeeded: number;
}

export interface LawView {
  readonly id: string;
  readonly family: string;
  readonly clue: string;
  readonly revealed: boolean;
}

export interface ObjectiveView {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly progress: number;
  readonly complete: boolean;
  readonly position?: WorldPoint;
}

export interface VictoryView {
  readonly status: "ongoing" | "victory" | "defeat" | "draw";
  readonly winnerId: number | null;
  readonly reason: string;
}

export interface WorldView {
  readonly tick: number;
  readonly seed: number;
  readonly width: number;
  readonly height: number;
  readonly terrain: readonly TerrainView[];
  readonly entities: readonly EntityView[];
  readonly players: readonly PlayerView[];
  readonly atlas: readonly AtlasEntryView[];
  readonly laws: readonly LawView[];
  readonly objectives: readonly ObjectiveView[];
  readonly weather: string;
  readonly stateHash: string;
  readonly victory: VictoryView;
}

export interface MatchDefinition {
  readonly seed: number;
  readonly doctrine: "adaptive" | "raider" | "fortress" | "investigator" | "expansionist";
  readonly mapSize: "compact" | "standard" | "expansive";
  readonly lawClarity: "guided" | "standard" | "subtle";
}

export interface GameAction {
  readonly id: string;
  readonly label: string;
  readonly glyph: string;
  readonly shortcut?: string;
  readonly cost?: string;
  readonly enabled: boolean;
}

export interface PlayerSettings {
  readonly uiScale: number;
  readonly highContrast: boolean;
  readonly reducedMotion: boolean;
  readonly edgeScroll: boolean;
  readonly tutorial: boolean;
  readonly screenShake: boolean;
  readonly colorAssist: boolean;
}

export interface MatchResultSummary {
  readonly outcome: "victory" | "defeat" | "draw";
  readonly title: string;
  readonly reason: string;
  readonly durationTicks: number;
  readonly entitiesCreated: number;
  readonly lawsVerified: number;
  readonly resourcesGathered: number;
}

export const EPOCH_NAMES = ["Hearth", "Guild", "Engine", "Horizon"] as const;

export const EMPTY_RESOURCES: Readonly<Record<ResourceKind, number>> = {
  provisions: 0,
  timber: 0,
  ore: 0,
  insight: 0,
};
