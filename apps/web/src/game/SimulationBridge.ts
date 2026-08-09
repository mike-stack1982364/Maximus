import type {
  BuildingType,
  CommandResult,
  CommandIntent,
  FormationType,
  GameConfig,
  GameSnapshot,
  ReplayFile,
  SerializedSimulation,
  UnitType,
  Vec2,
  WorkerRequest,
  WorkerResponse,
} from "@axiarch/protocol";
import type { ActionRequest, ContextOrderRequest } from "./AxiarchScene";
import {
  type AtlasConfidence,
  type EntityOrder,
  type EntityView,
  type MatchDefinition,
  type MatchResultSummary,
  type ObjectiveView,
  type TerrainView,
  type WorldView,
} from "./view";

const PLAYER_ID = 1;

const BUILDING_ACTIONS: Readonly<Record<string, BuildingType>> = {
  "build-dwelling": "dwelling",
  "build-storehouse": "storehouse",
  "build-barracks": "barracks",
  "build-range": "range",
  "build-stable": "stable",
  "build-workshop": "workshop",
  "build-watchtower": "watchtower",
  "build-atlas": "atlas",
  "build-beacon": "beacon",
};

const TRAIN_ACTIONS: Readonly<Record<string, UnitType>> = {
  "train-worker": "worker",
  "train-scout": "scout",
  "train-line": "line",
  "train-guard": "guard",
  "train-skirmisher": "skirmisher",
  "train-rider": "rider",
  "train-siege": "siege",
};

const FORMATION_ACTIONS: Readonly<Record<string, FormationType>> = {
  "formation-line": "line",
  "formation-loose": "loose",
  "formation-wedge": "wedge",
  "formation-hold": "hold",
};

function integerPoint(point: { readonly x: number; readonly y: number }): Vec2 {
  return { x: Math.floor(point.x), y: Math.floor(point.y) };
}

function unitOrder(kind: string): EntityOrder {
  if (kind === "move" || kind === "attack" || kind === "gather" || kind === "build") return kind;
  return "idle";
}

function confidence(evidence: number, required: number, discovered: boolean): AtlasConfidence {
  if (discovered) return "verified";
  if (evidence >= Math.ceil(required * 0.6)) return "supported";
  if (evidence > 0) return "observed";
  return "unknown";
}

interface Deferred<T> {
  readonly resolve: (value: T) => void;
  readonly reject: (reason: Error) => void;
}

export interface SaveCapture {
  readonly save: SerializedSimulation;
  readonly snapshot: GameSnapshot;
}

export class SimulationBridge {
  private readonly worker: Worker;
  private latestSnapshot: GameSnapshot | null = null;
  private snapshotDirty = false;
  private paused = false;
  private definition: MatchDefinition;
  private createdEntityIds = new Set<number>();
  private initialEntityIds = new Set<number>();
  private resourcesGathered = 0;
  private previousStockpileTotal = 0;
  private lastPublishedTick = 0;
  private nextRequestId = 1;
  private disposed = false;
  private readonly readyRequests = new Map<number, Deferred<GameSnapshot>>();
  private readonly commandRequests = new Map<number, Deferred<CommandResult>>();
  private readonly saveRequests = new Map<number, Deferred<SaveCapture>>();
  private readonly replayRequests = new Map<number, Deferred<ReplayFile>>();

  private constructor(definition: MatchDefinition) {
    this.definition = definition;
    this.worker = new Worker(new URL("../../../../packages/sim/src/worker.ts", import.meta.url), {
      type: "module",
      name: "axiarch-authoritative-simulation",
    });
    this.worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
      this.handleWorkerMessage(event.data);
    });
    this.worker.addEventListener("error", (event) => {
      this.rejectAll(new Error(event.message || "Simulation worker failed"));
    });
  }

  static async create(definition: MatchDefinition): Promise<SimulationBridge> {
    const bridge = new SimulationBridge(definition);
    try {
      const snapshot = await bridge.requestReady({
        type: "start",
        config: bridge.configForDefinition(definition),
        perspectivePlayerId: PLAYER_ID,
      });
      bridge.applySnapshot(snapshot);
      bridge.snapshotDirty = true;
      bridge.resetTelemetry();
      return bridge;
    } catch (error) {
      bridge.dispose();
      throw error;
    }
  }

  static async fromSave(
    save: SerializedSimulation,
    definition: MatchDefinition,
  ): Promise<SimulationBridge> {
    const bridge = new SimulationBridge(definition);
    try {
      const snapshot = await bridge.requestReady({
        type: "load",
        save,
        perspectivePlayerId: PLAYER_ID,
      });
      bridge.applySnapshot(snapshot);
      bridge.definition = {
        ...definition,
        seed: snapshot.seed,
        mapSize: snapshot.width <= 40 ? "compact" : snapshot.width <= 56 ? "standard" : "expansive",
      };
      bridge.snapshotDirty = true;
      bridge.resetTelemetry();
      return bridge;
    } catch (error) {
      bridge.dispose();
      throw error;
    }
  }

  get currentDefinition(): MatchDefinition {
    return this.definition;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get ended(): boolean {
    return this.latestSnapshot?.victory.ended ?? false;
  }

  setPaused(value: boolean): void {
    this.paused = value;
    this.post({ type: "pause", paused: value });
  }

  setSpeed(value: number): void {
    const multiplier = value <= 0.5 ? 0.5 : value >= 1.5 ? 1.5 : value <= 0.75 ? 0.75 : 1;
    this.post({ type: "speed", multiplier });
  }

  advance(_elapsedMilliseconds: number): boolean {
    if (!this.snapshotDirty) return false;
    this.snapshotDirty = false;
    return true;
  }

  getWorldView(): WorldView {
    return this.toWorldView(this.requireSnapshot());
  }

  async issueContextOrder(request: ContextOrderRequest): Promise<string> {
    const { target, entityIds, queued } = request;
    let intent: CommandIntent;
    if (target?.kind === "resource") {
      intent = { kind: "gather", entityIds: [...entityIds], nodeId: -target.id - 1, queue: queued };
    } else if (target && target.ownerId !== null && target.ownerId !== PLAYER_ID) {
      intent = { kind: "attack", entityIds: [...entityIds], targetId: target.id, queue: queued };
    } else {
      intent = {
        kind: "move",
        entityIds: [...entityIds],
        target: integerPoint(request.point),
        queue: queued,
      };
    }
    return this.issue(intent);
  }

  async issueAction(request: ActionRequest): Promise<string> {
    const buildingType = BUILDING_ACTIONS[request.actionId];
    if (buildingType && request.point) {
      return this.issue({
        kind: "build",
        workerIds: [...request.entityIds],
        buildingType,
        position: integerPoint(request.point),
      });
    }
    const unitType = TRAIN_ACTIONS[request.actionId];
    if (unitType) {
      const buildingId = request.entityIds[0];
      if (buildingId === undefined) return "Select a production building first";
      return this.issue({ kind: "train", buildingId, unitType });
    }
    const formation = FORMATION_ACTIONS[request.actionId];
    if (formation)
      return this.issue({ kind: "setFormation", entityIds: [...request.entityIds], formation });
    const buildingId = request.entityIds[0];
    if (request.actionId === "advance-epoch" && buildingId !== undefined)
      return this.issue({ kind: "advanceEpoch", buildingId });
    if (request.actionId === "cancel-queue" && buildingId !== undefined)
      return this.issue({ kind: "cancelQueue", buildingId });
    if (request.actionId === "set-rally" && buildingId !== undefined && request.point) {
      return this.issue({ kind: "setRally", buildingId, position: integerPoint(request.point) });
    }
    return "Command unavailable";
  }

  async serialize(): Promise<SerializedSimulation> {
    return (await this.captureSave()).save;
  }

  captureSave(): Promise<SaveCapture> {
    const requestId = this.allocateRequestId();
    return new Promise((resolve, reject) => {
      this.saveRequests.set(requestId, { resolve, reject });
      this.post({ type: "save", requestId });
    });
  }

  replay(): Promise<ReplayFile> {
    const requestId = this.allocateRequestId();
    return new Promise((resolve, reject) => {
      this.replayRequests.set(requestId, { resolve, reject });
      this.post({ type: "replay", requestId });
    });
  }

  resultSummary(): MatchResultSummary {
    const snapshot = this.requireSnapshot();
    const outcome =
      snapshot.victory.route === "draw"
        ? "draw"
        : snapshot.victory.winnerId === PLAYER_ID
          ? "victory"
          : "defeat";
    return {
      outcome,
      title:
        outcome === "victory"
          ? "The world yields"
          : outcome === "draw"
            ? "The world endures"
            : "The seat has fallen",
      reason:
        snapshot.victory.message ??
        (outcome === "victory"
          ? "Your interpretation became dominion."
          : "The rival found the decisive relation first."),
      durationTicks: snapshot.victory.endedTick ?? snapshot.tick,
      entitiesCreated: this.createdEntityIds.size,
      lawsVerified: snapshot.laws.filter(({ discovered }) => discovered).length,
      resourcesGathered: this.resourcesGathered,
    };
  }

  private async issue(intent: CommandIntent): Promise<string> {
    const requestId = this.allocateRequestId();
    const result = await new Promise<CommandResult>((resolve, reject) => {
      this.commandRequests.set(requestId, { resolve, reject });
      this.post({ type: "command", requestId, playerId: PLAYER_ID, intent });
    });
    return result.accepted
      ? "Order received"
      : `Order rejected: ${result.reason ?? "unknown constraint"}`;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.rejectAll(new Error("Simulation bridge was disposed"));
    this.worker.terminate();
  }

  private requestReady(
    request:
      | {
          readonly type: "start";
          readonly config: GameConfig;
          readonly perspectivePlayerId?: number;
        }
      | {
          readonly type: "load";
          readonly save: SerializedSimulation;
          readonly perspectivePlayerId?: number;
        },
  ): Promise<GameSnapshot> {
    const requestId = this.allocateRequestId();
    return new Promise((resolve, reject) => {
      this.readyRequests.set(requestId, { resolve, reject });
      this.post({ ...request, requestId });
    });
  }

  private handleWorkerMessage(response: WorkerResponse): void {
    switch (response.type) {
      case "ready":
        this.resolveRequest(this.readyRequests, response.requestId, response.snapshot);
        return;
      case "snapshot":
        this.applySnapshot(response.snapshot);
        return;
      case "commandResult":
        this.resolveRequest(this.commandRequests, response.requestId, response.result);
        return;
      case "saved":
        this.resolveRequest(this.saveRequests, response.requestId, {
          save: response.save,
          snapshot: response.snapshot,
        });
        return;
      case "replay":
        this.resolveRequest(this.replayRequests, response.requestId, response.replay);
        return;
      case "error": {
        const error = new Error(response.message);
        if (response.requestId === undefined || !this.rejectRequest(response.requestId, error)) {
          this.rejectAll(error);
        }
        return;
      }
    }
  }

  private applySnapshot(snapshot: GameSnapshot): void {
    if (this.latestSnapshot !== null) this.recordTelemetry(snapshot);
    this.latestSnapshot = snapshot;
    this.lastPublishedTick = snapshot.tick;
    this.snapshotDirty = true;
  }

  private requireSnapshot(): GameSnapshot {
    if (this.latestSnapshot === null) throw new Error("Simulation worker is not ready");
    return this.latestSnapshot;
  }

  private allocateRequestId(): number {
    if (this.disposed) throw new Error("Simulation bridge is disposed");
    const requestId = this.nextRequestId;
    this.nextRequestId += 1;
    return requestId;
  }

  private post(request: WorkerRequest): void {
    if (this.disposed) throw new Error("Simulation bridge is disposed");
    this.worker.postMessage(request);
  }

  private resolveRequest<T>(requests: Map<number, Deferred<T>>, requestId: number, value: T): void {
    const request = requests.get(requestId);
    if (!request) return;
    requests.delete(requestId);
    request.resolve(value);
  }

  private rejectRequest(requestId: number, error: Error): boolean {
    const request =
      this.readyRequests.get(requestId) ??
      this.commandRequests.get(requestId) ??
      this.saveRequests.get(requestId) ??
      this.replayRequests.get(requestId);
    if (!request) return false;
    this.readyRequests.delete(requestId);
    this.commandRequests.delete(requestId);
    this.saveRequests.delete(requestId);
    this.replayRequests.delete(requestId);
    request.reject(error);
    return true;
  }

  private rejectAll(error: Error): void {
    const pending = [
      ...this.readyRequests.values(),
      ...this.commandRequests.values(),
      ...this.saveRequests.values(),
      ...this.replayRequests.values(),
    ];
    this.readyRequests.clear();
    this.commandRequests.clear();
    this.saveRequests.clear();
    this.replayRequests.clear();
    for (const request of pending) request.reject(error);
  }

  private configForDefinition(definition: MatchDefinition): GameConfig {
    const dimensions: Readonly<Record<MatchDefinition["mapSize"], readonly [number, number]>> = {
      compact: [40, 30],
      standard: [56, 42],
      expansive: [72, 54],
    };
    const [mapWidth, mapHeight] = dimensions[definition.mapSize];
    return {
      seed: definition.seed,
      mapWidth,
      mapHeight,
      players: [
        {
          id: PLAYER_ID,
          name: "Wayfarer Compact",
          controller: "human",
          color: 0xf0c873,
          team: PLAYER_ID,
        },
        {
          id: 2,
          name: "Ashen Synod",
          controller: "ai",
          color: 0xd86753,
          team: 2,
          doctrine: definition.doctrine,
        },
      ],
      maxTicks:
        definition.mapSize === "compact"
          ? 24_000
          : definition.mapSize === "standard"
            ? 36_000
            : 48_000,
      victoryRoutes: ["conquest", "convergence", "horizon"],
    };
  }

  private toWorldView(snapshot: GameSnapshot): WorldView {
    const terrain = snapshot.terrain.map<TerrainView>((cell) => ({
      x: cell.position.x,
      y: cell.position.y,
      type: cell.terrain,
      visible: cell.visible,
      explored: cell.explored,
      elevation: cell.elevation,
    }));
    const terrainByPosition = new Map(terrain.map((cell) => [`${cell.x},${cell.y}`, cell]));
    const entities: EntityView[] = snapshot.entities.map((entity) => {
      const explored =
        terrainByPosition.get(`${entity.position.x},${entity.position.y}`)?.explored ??
        entity.visible;
      if (entity.category === "unit") {
        return {
          id: entity.id,
          kind: "unit",
          ownerId: entity.ownerId,
          type: entity.unitType,
          position: entity.position,
          hp: entity.hp,
          maxHp: entity.maxHp,
          visible: entity.visible,
          explored,
          order: unitOrder(entity.order.kind),
          radius: entity.unitType === "siege" ? 0.55 : entity.unitType === "rider" ? 0.42 : 0.32,
          formation: entity.formation,
        };
      }
      return {
        id: entity.id,
        kind: "building",
        ownerId: entity.ownerId,
        type: entity.buildingType,
        position: entity.position,
        hp: entity.hp,
        maxHp: entity.maxHp,
        visible: entity.visible,
        explored,
        order: entity.queue.length > 0 ? "train" : entity.construction < 1_000 ? "build" : "idle",
        radius: entity.buildingType === "citadel" || entity.buildingType === "beacon" ? 0.9 : 0.7,
        queue: entity.queue.map((item) => ({
          type: item.unitType ?? "epoch",
          progress: item.progress / Math.max(1, item.required),
        })),
      };
    });
    for (const node of snapshot.resourceNodes) {
      const explored =
        terrainByPosition.get(`${node.position.x},${node.position.y}`)?.explored ?? node.visible;
      entities.push({
        id: -node.id - 1,
        kind: "resource",
        ownerId: null,
        type: node.kind,
        position: node.position,
        hp: node.remaining,
        maxHp: node.maximum,
        visible: node.visible,
        explored,
        order: "idle",
        radius: 0.55,
        amount: node.remaining,
        resourceKind: node.kind,
      });
    }
    return {
      tick: snapshot.tick,
      seed: snapshot.seed,
      width: snapshot.width,
      height: snapshot.height,
      terrain,
      entities,
      players: snapshot.players.map((player) => ({
        id: player.id,
        name: player.name,
        faction: player.name,
        epoch: player.epoch,
        population: player.population,
        populationCap: player.populationCap,
        resources: player.resources,
      })),
      atlas: snapshot.laws
        .filter((law) => law.discovered || law.evidence > 0)
        .map((law) => ({
          id: law.id,
          title: law.title,
          description: law.discovered && law.effect ? law.effect : law.hint,
          confidence: confidence(law.evidence, law.evidenceRequired, law.discovered),
          evidence: law.evidence,
          evidenceNeeded: law.evidenceRequired,
        })),
      laws: snapshot.laws.map((law) => ({
        id: law.id,
        family: law.family,
        clue: law.hint,
        revealed: law.discovered,
      })),
      objectives: this.objectives(snapshot),
      weather: `${snapshot.weather.type} · ${snapshot.weather.forecast} forecast`,
      stateHash: snapshot.stateHash,
      victory: snapshot.victory.ended
        ? {
            status:
              snapshot.victory.route === "draw"
                ? "draw"
                : snapshot.victory.winnerId === PLAYER_ID
                  ? "victory"
                  : "defeat",
            winnerId: snapshot.victory.winnerId ?? null,
            reason: snapshot.victory.message ?? snapshot.victory.route ?? "match ended",
          }
        : { status: "ongoing", winnerId: null, reason: "" },
    };
  }

  private objectives(snapshot: GameSnapshot): readonly ObjectiveView[] {
    const rival = snapshot.players.find(({ id }) => id !== PLAYER_ID);
    const objectives: ObjectiveView[] = [
      {
        id: "conquest",
        title: "Break the rival seat",
        description: "Destroy the rival Origin Citadel or force elimination.",
        progress: rival?.eliminated ? 1 : 0,
        complete: rival?.eliminated ?? false,
      },
    ];
    for (const [index, nexus] of snapshot.objectives.entries()) {
      objectives.push({
        id: `nexus-${nexus.id}`,
        title: `Bind world nexus ${index + 1}`,
        description: nexus.contested
          ? "The nexus is contested."
          : nexus.controllerId === PLAYER_ID
            ? "Controlled; bind one more nexus and hold both."
            : "Control this highland with a military formation.",
        progress:
          nexus.controllerId === PLAYER_ID ? nexus.progress / Math.max(1, nexus.requiredTicks) : 0,
        complete:
          snapshot.victory.ended &&
          snapshot.victory.winnerId === PLAYER_ID &&
          snapshot.victory.route === "convergence",
        position: nexus.position,
      });
    }
    const player = snapshot.players.find(({ id }) => id === PLAYER_ID);
    objectives.push({
      id: "horizon",
      title: "Raise a Horizon Beacon",
      description:
        player?.epoch === 4
          ? "Build and defend a Horizon Beacon until its signal stabilizes."
          : "Reach the Horizon epoch to unlock the final project.",
      progress: (player?.horizonTicks ?? 0) / 1_200,
      complete:
        snapshot.victory.ended &&
        snapshot.victory.winnerId === PLAYER_ID &&
        snapshot.victory.route === "horizon",
    });
    objectives.push({
      id: "interpret",
      title: "Interpret the causal grammar",
      description: "Gather repeatable evidence until one world law is verified.",
      progress: snapshot.laws.some(({ discovered }) => discovered)
        ? 1
        : Math.max(
            0,
            ...snapshot.laws.map((law) => law.evidence / Math.max(1, law.evidenceRequired)),
          ),
      complete: snapshot.laws.some(({ discovered }) => discovered),
    });
    return objectives;
  }

  private resetTelemetry(): void {
    const snapshot = this.requireSnapshot();
    this.initialEntityIds = new Set(snapshot.entities.map(({ id }) => id));
    this.createdEntityIds.clear();
    this.previousStockpileTotal = this.stockpileTotal(snapshot);
    this.resourcesGathered = 0;
    this.lastPublishedTick = snapshot.tick;
  }

  private recordTelemetry(snapshot: GameSnapshot): void {
    for (const entity of snapshot.entities) {
      if (entity.ownerId === PLAYER_ID && !this.initialEntityIds.has(entity.id))
        this.createdEntityIds.add(entity.id);
    }
    const current = this.stockpileTotal(snapshot);
    this.resourcesGathered += Math.max(0, current - this.previousStockpileTotal);
    this.previousStockpileTotal = current;
  }

  private stockpileTotal(snapshot: GameSnapshot): number {
    const resources = snapshot.players.find(({ id }) => id === PLAYER_ID)?.resources;
    return resources
      ? resources.provisions + resources.timber + resources.ore + resources.insight
      : 0;
  }
}
