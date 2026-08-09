import {
  PROTOCOL_VERSION,
  TICKS_PER_SECOND,
  type AtlasEvidenceSnapshot,
  type AIDoctrine,
  type BuildingSnapshot,
  type BuildingType,
  type CausalLawSnapshot,
  type Command,
  type CommandIntent,
  type CommandResult,
  type EntitySnapshot,
  type Epoch,
  type GameConfig,
  type GameSnapshot,
  type JsonValue,
  type LawFamily,
  type PlayerId,
  type PlayerSnapshot,
  type ReplayFile,
  type ResourceKind,
  type ResourceNodeSnapshot,
  type ResourceStockpile,
  type SerializedSimulation,
  type TerrainSnapshot,
  type UnitOrderSnapshot,
  type UnitSnapshot,
  type UnitType,
  type Vec2,
  type VictoryRoute,
  type WeatherType,
  type WorldObjectiveSnapshot,
} from "@axiarch/protocol";
import { createInitialAIState, planAI } from "./ai.js";
import {
  BUILDING_DEFINITIONS,
  CAUSAL_LAWS,
  EPOCH_COSTS,
  EPOCH_RESEARCH_TICKS,
  TERRAIN_DEFINITIONS,
  UNIT_DEFINITIONS,
  publicLawSnapshot,
  type CausalLawDefinition,
} from "./content.js";
import { hashDeterministic } from "./hash.js";
import { chebyshevDistance, generateFairWorld, inBounds, tileIndex } from "./map.js";
import { coordinateHash, DeterministicRng, normalizeSeed } from "./prng.js";
import { compareOrdinal, periodicScale } from "./math.js";
import type {
  BuildingState,
  EntityState,
  NormalizedConfig,
  PlayerState,
  ResourceNodeState,
  SimulationState,
  TileState,
  UnitState,
} from "./state.js";

const MAX_RESOURCE = 2_000_000_000;
const MAX_ENTITIES = 2_500;
const COMPLETE = 1000;
const CONVERGENCE_REQUIRED_TICKS = 900;
const HORIZON_REQUIRED_TICKS = 1_200;
const DEFAULT_MAX_TICKS = TICKS_PER_SECOND * 60 * 20;
const WEATHER_SEQUENCE: readonly WeatherType[] = ["clear", "rain", "mist", "clear", "gale", "heat"];
const DEFAULT_COLORS = [0x46b4ff, 0xff695c, 0x80d16b, 0xe8b95a] as const;

const emptyStockpile = (): ResourceStockpile => ({ provisions: 0, timber: 0, ore: 0, insight: 0 });
const startingStockpile = (): ResourceStockpile => ({
  provisions: 600,
  timber: 500,
  ore: 300,
  insight: 120,
});

export interface SimulationOptions {
  /** Primarily for deterministic diagnostic playback. */
  autonomousAI?: boolean;
}

export interface InvariantReport {
  tick: number;
  entities: number;
  nodes: number;
  stateHash: string;
}

/** Authoritative, fixed-tick, renderer-independent RTS simulation. */
export class GameSimulation {
  private state: SimulationState;
  private autonomousAI: boolean;
  /** Derived from immutable terrain; excluded from saves and state hashes. */
  private readonly pathFields = new Map<string, Int32Array>();

  public constructor(config: GameConfig, options: SimulationOptions = {}) {
    this.state = createInitialState(config);
    this.autonomousAI = options.autonomousAI ?? true;
    this.updateVisibility();
    this.assertInvariants();
  }

  public static fromSerialized(serialized: SerializedSimulation): GameSimulation {
    if (
      serialized.version !== PROTOCOL_VERSION ||
      serialized.state === null ||
      typeof serialized.state !== "object"
    ) {
      throw new Error("Unsupported or malformed Axiarch save");
    }
    const restored = cloneJson(serialized.state) as unknown as SimulationState;
    validateRestoredState(restored);
    const simulation = new GameSimulation(restored.originalConfig);
    simulation.state = restored;
    simulation.autonomousAI = true;
    simulation.assertInvariants();
    return simulation;
  }

  public get tick(): number {
    return this.state.tick;
  }

  public get ended(): boolean {
    return this.state.victory.ended;
  }

  public get config(): Readonly<NormalizedConfig> {
    return this.state.config;
  }

  /** Makes a correctly versioned, monotonically sequenced local command. */
  public createCommand(
    playerId: PlayerId,
    intent: CommandIntent,
    executeTick = this.state.tick + 1,
  ): Command {
    return {
      version: PROTOCOL_VERSION,
      playerId,
      executeTick: Math.trunc(executeTick),
      sequence: this.nextSequenceFor(playerId),
      ...cloneJson(intent),
    } as Command;
  }

  /** Convenience wrapper used by the worker and local clients. */
  public issueCommand(
    playerId: PlayerId,
    intent: CommandIntent,
    executeTick = this.state.tick + 1,
  ): CommandResult {
    return this.enqueueCommand(this.createCommand(playerId, intent, executeTick));
  }

  /**
   * Transport acceptance only. Resource/ownership legality is evaluated on the
   * execution tick so every peer observes the same decision.
   */
  public enqueueCommand(command: Command): CommandResult {
    if (this.state.victory.ended) return { accepted: false, reason: "match-ended" };
    let copy: Command;
    try {
      if (!isStructurallyValidCommand(command)) return { accepted: false, reason: "malformed" };
      // The transport boundary may receive hostile object graphs rather than
      // actual JSON. Clone before any mutation so cycles, BigInts, or throwing
      // accessors fail closed without corrupting the command queue.
      copy = cloneJson(command);
    } catch {
      return { accepted: false, reason: "malformed" };
    }
    const player = this.player(command.playerId);
    if (player === undefined || player.eliminated)
      return { accepted: false, reason: "invalid-player" };
    if (
      command.executeTick <= this.state.tick ||
      command.executeTick > this.state.config.maxTicks + 1
    ) {
      return { accepted: false, reason: "invalid-tick" };
    }
    const highestSequence = Math.max(
      player.lastSequence,
      ...this.state.pendingCommands
        .filter((candidate) => candidate.playerId === command.playerId)
        .map((candidate) => candidate.sequence),
    );
    if (command.sequence <= highestSequence) return { accepted: false, reason: "stale-sequence" };

    this.state.pendingCommands.push(copy);
    this.state.pendingCommands.sort(commandOrder);
    this.state.replayCommands.push(copy);
    return { accepted: true, scheduledTick: command.executeTick };
  }

  /** Advances exact 20 Hz logical ticks; it never reads elapsed wall-clock time. */
  public step(ticks = 1): GameSnapshot {
    this.advance(ticks);
    return this.getSnapshot();
  }

  /** Headless/worker hot path when the caller does not need an immediate view. */
  public advance(ticks = 1): void {
    const count = Math.max(0, Math.min(100_000, Math.trunc(ticks)));
    for (let index = 0; index < count && !this.state.victory.ended; index += 1) {
      this.stepOne();
    }
  }

  public getSnapshot(playerId?: PlayerId, omniscient = playerId === undefined): GameSnapshot {
    return this.buildSnapshot(playerId, omniscient, this.getStateHash());
  }

  public getStateHash(): string {
    // Static terrain is regenerated from seed/config; hashing dynamic state is sufficient.
    return hashDeterministic({
      config: this.state.config,
      tick: this.state.tick,
      rngState: this.state.rngState,
      nextEntityId: this.state.nextEntityId,
      nodes: this.state.nodes,
      entities: this.state.entities,
      players: this.state.players,
      laws: this.state.laws,
      weather: this.state.weather,
      victory: this.state.victory,
      pendingCommands: this.state.pendingCommands,
      replayCommands: this.state.replayCommands,
    });
  }

  public serialize(): SerializedSimulation {
    const state = cloneJson(this.state) as unknown as { [key: string]: JsonValue };
    return { version: PROTOCOL_VERSION, state };
  }

  /** Replay contains human inputs; deterministic AI regenerates its own decisions. */
  public getReplay(): ReplayFile {
    const humanIds = new Set(
      this.state.config.players
        .filter((player) => player.controller === "human")
        .map((player) => player.id),
    );
    return {
      version: PROTOCOL_VERSION,
      config: cloneJson(this.state.originalConfig),
      commands: this.state.replayCommands
        .filter((command) => humanIds.has(command.playerId))
        .map(cloneJson),
      finalTick: this.state.tick,
      finalHash: this.getStateHash(),
    };
  }

  public getCommandCount(): number {
    return this.state.replayCommands.length;
  }

  public assertInvariants(): InvariantReport {
    const { width, height } = dimensions(this.state);
    if (this.state.tiles.length !== width * height)
      throw new Error("Invariant: tile count mismatch");
    if (this.state.tick < 0 || !Number.isInteger(this.state.tick))
      throw new Error("Invariant: invalid tick");
    if (this.state.entities.length > MAX_ENTITIES)
      throw new Error("Invariant: entity safety cap exceeded");

    const playerIds = new Set(this.state.players.map((player) => player.id));
    if (playerIds.size !== this.state.players.length)
      throw new Error("Invariant: duplicate player id");
    const entityIds = new Set<number>();
    for (const entity of this.state.entities) {
      if (entityIds.has(entity.id)) throw new Error(`Invariant: duplicate entity ${entity.id}`);
      entityIds.add(entity.id);
      if (!playerIds.has(entity.ownerId)) throw new Error(`Invariant: orphan entity ${entity.id}`);
      if (!inBounds(entity.position, width, height))
        throw new Error(`Invariant: entity ${entity.id} out of bounds`);
      if (!Number.isInteger(entity.hp) || entity.hp <= 0)
        throw new Error(`Invariant: entity ${entity.id} has invalid hp`);
      if (entity.category === "unit") {
        if (UNIT_DEFINITIONS[entity.unitType] === undefined)
          throw new Error(`Invariant: invalid unit ${entity.id}`);
        if (entity.cohesion < 0 || entity.cohesion > COMPLETE)
          throw new Error(`Invariant: invalid cohesion ${entity.id}`);
      } else {
        if (BUILDING_DEFINITIONS[entity.buildingType] === undefined)
          throw new Error(`Invariant: invalid building ${entity.id}`);
        if (entity.construction < 0 || entity.construction > COMPLETE)
          throw new Error(`Invariant: invalid construction ${entity.id}`);
      }
    }

    const nodeIds = new Set<number>();
    for (const node of this.state.nodes) {
      if (nodeIds.has(node.id)) throw new Error(`Invariant: duplicate node ${node.id}`);
      nodeIds.add(node.id);
      if (!inBounds(node.position, width, height))
        throw new Error(`Invariant: node ${node.id} out of bounds`);
      if (node.remaining < 0 || node.remaining > node.maximum)
        throw new Error(`Invariant: node ${node.id} amount invalid`);
    }
    for (const player of this.state.players) {
      for (const value of Object.values(player.resources)) {
        if (!Number.isInteger(value) || value < 0 || value > MAX_RESOURCE)
          throw new Error(`Invariant: player ${player.id} resource invalid`);
      }
      if (player.visible.length !== width * height || player.explored.length !== width * height) {
        throw new Error(`Invariant: player ${player.id} fog dimensions invalid`);
      }
      const population = this.population(player.id);
      const populationCap = this.populationCap(player.id);
      if (
        !Number.isInteger(population) ||
        !Number.isInteger(populationCap) ||
        population < 0 ||
        populationCap < 0 ||
        population > MAX_ENTITIES * 3
      ) {
        throw new Error(`Invariant: player ${player.id} population is out of bounds`);
      }
    }
    assertIntegerTree(this.state);
    return {
      tick: this.state.tick,
      entities: this.state.entities.length,
      nodes: this.state.nodes.length,
      stateHash: this.getStateHash(),
    };
  }

  private stepOne(): void {
    this.state.tick += 1;
    this.applyScheduledCommands();
    if (this.autonomousAI) this.runAI();
    this.updateWeather();
    this.regenerateResources();
    this.updateConstruction();
    this.updateProduction();
    this.updateSupplyAndCohesion();
    this.updateUnits();
    this.removeDestroyedEntities();
    if (this.state.tick % 5 === 0) this.updateVisibility();
    this.updateVictory();
  }

  private applyScheduledCommands(): void {
    const due: Command[] = [];
    const future: Command[] = [];
    for (const command of this.state.pendingCommands) {
      if (command.executeTick <= this.state.tick) due.push(command);
      else future.push(command);
    }
    this.state.pendingCommands = future;
    for (const command of due.sort(commandOrder)) {
      const player = this.player(command.playerId);
      if (player === undefined || player.eliminated || command.sequence <= player.lastSequence)
        continue;
      player.lastSequence = command.sequence;
      this.executeCommand(command, player);
    }
  }

  private executeCommand(command: Command, player: PlayerState): void {
    switch (command.kind) {
      case "move":
        this.assignUnitOrder(
          player,
          command.entityIds,
          { kind: "move", target: this.clampPosition(command.target) },
          command.queue,
        );
        return;
      case "attack":
        if (this.isEntityVisibleTo(command.targetId, player.id)) {
          this.assignUnitOrder(
            player,
            command.entityIds,
            { kind: "attack", targetId: command.targetId },
            command.queue,
          );
        }
        return;
      case "gather":
        if (
          this.node(command.nodeId) !== undefined &&
          this.isNodeKnownTo(command.nodeId, player.id)
        ) {
          this.assignUnitOrder(
            player,
            command.entityIds,
            { kind: "gather", nodeId: command.nodeId },
            command.queue,
            true,
          );
        }
        return;
      case "build":
        this.startBuilding(player, command.workerIds, command.buildingType, command.position);
        return;
      case "train":
        this.queueUnit(player, command.buildingId, command.unitType, command.count ?? 1);
        return;
      case "advanceEpoch":
        this.queueEpoch(player, command.buildingId);
        return;
      case "setFormation":
        for (const id of sortedUnique(command.entityIds)) {
          const unit = this.ownedUnit(id, player.id);
          if (unit !== undefined) {
            unit.formation = command.formation;
            unit.cohesion = Math.max(0, unit.cohesion - 120);
          }
        }
        return;
      case "setRally": {
        const building = this.ownedBuilding(command.buildingId, player.id);
        if (building !== undefined) building.rallyPoint = this.clampPosition(command.position);
        return;
      }
      case "cancelQueue":
        this.cancelQueue(player, command.buildingId, command.queueIndex ?? 0);
        return;
    }
  }

  private assignUnitOrder(
    player: PlayerState,
    ids: number[],
    order: UnitOrderSnapshot,
    queue = false,
    workersOnly = false,
  ): void {
    for (const id of sortedUnique(ids)) {
      const unit = this.ownedUnit(id, player.id);
      if (unit === undefined || (workersOnly && unit.unitType !== "worker")) continue;
      if (queue) unit.queuedOrders.push(cloneJson(order));
      else {
        unit.order = cloneJson(order);
        unit.queuedOrders = [];
        unit.cohesion = Math.max(0, unit.cohesion - 45);
      }
    }
  }

  private startBuilding(
    player: PlayerState,
    workerIds: number[],
    type: BuildingType,
    rawPosition: Vec2,
  ): void {
    if (this.state.entities.length >= MAX_ENTITIES) return;
    const definition = BUILDING_DEFINITIONS[type];
    const workers = sortedUnique(workerIds)
      .map((id) => this.ownedUnit(id, player.id))
      .filter((unit): unit is UnitState => unit?.unitType === "worker");
    const position = this.clampPosition(rawPosition);
    if (workers.length === 0) return;
    const unfinished = this.buildings().find(
      (building) =>
        building.ownerId === player.id &&
        building.buildingType === type &&
        building.position.x === position.x &&
        building.position.y === position.y &&
        building.construction < COMPLETE,
    );
    if (unfinished !== undefined) {
      for (const worker of workers) {
        worker.order = { kind: "build", buildingId: unfinished.id };
        worker.queuedOrders = [];
      }
      return;
    }
    if (definition.epoch > player.epoch || !hasResources(player.resources, definition.cost)) return;
    if (!this.isBuildable(position, player.id)) return;

    spend(player.resources, definition.cost);
    const building: BuildingState = {
      category: "building",
      id: this.state.nextEntityId,
      ownerId: player.id,
      buildingType: type,
      position,
      hp: Math.max(1, Math.trunc(definition.hp / 10)),
      construction: 100,
      queue: [],
      rallyPoint: { ...position },
    };
    this.state.nextEntityId += 1;
    this.state.entities.push(building);
    this.state.entities.sort((a, b) => a.id - b.id);
    for (const worker of workers) {
      worker.order = { kind: "build", buildingId: building.id };
      worker.queuedOrders = [];
    }
  }

  private queueUnit(
    player: PlayerState,
    buildingId: number,
    unitType: UnitType,
    requestedCount: number,
  ): void {
    const building = this.ownedBuilding(buildingId, player.id);
    const definition = UNIT_DEFINITIONS[unitType];
    if (
      building === undefined ||
      building.construction < COMPLETE ||
      !definition.producer.includes(building.buildingType) ||
      definition.epoch > player.epoch
    )
      return;
    const count = Math.max(1, Math.min(5, Math.trunc(requestedCount)));
    for (let index = 0; index < count && building.queue.length < 8; index += 1) {
      if (!hasResources(player.resources, definition.cost)) break;
      if (
        this.population(player.id) + this.queuedPopulation(player.id) + definition.population >
        this.populationCap(player.id)
      )
        break;
      spend(player.resources, definition.cost);
      building.queue.push({
        kind: "unit",
        unitType,
        progress: 0,
        required: definition.trainTicks,
        paid: cloneJson(definition.cost),
      });
    }
  }

  private queueEpoch(player: PlayerState, buildingId: number): void {
    if (player.epoch >= 4) return;
    const building = this.ownedBuilding(buildingId, player.id);
    if (
      building === undefined ||
      building.buildingType !== "citadel" ||
      building.construction < COMPLETE ||
      building.queue.some((item) => item.kind === "epoch")
    )
      return;
    const target = (player.epoch + 1) as 2 | 3 | 4;
    const cost = EPOCH_COSTS[target];
    if (!hasResources(player.resources, cost)) return;
    spend(player.resources, cost);
    building.queue.push({
      kind: "epoch",
      progress: 0,
      required: EPOCH_RESEARCH_TICKS[target],
      targetEpoch: target,
      paid: cloneJson(cost),
    });
  }

  private cancelQueue(player: PlayerState, buildingId: number, queueIndex: number): void {
    const building = this.ownedBuilding(buildingId, player.id);
    const index = Math.max(0, Math.trunc(queueIndex));
    if (building === undefined || index >= building.queue.length) return;
    const [item] = building.queue.splice(index, 1);
    if (item === undefined) return;
    addStockpile(player.resources, scaleStockpile(item.paid, 75));
  }

  private runAI(): void {
    for (const player of [...this.state.players].sort((a, b) => a.id - b.id)) {
      if (player.controller !== "ai" || player.ai === undefined || player.eliminated) continue;
      if (this.state.tick < player.ai.nextThinkTick) continue;
      const snapshot = this.buildSnapshot(player.id, false, "fog-bound");
      const intents = planAI(snapshot, player.id, player.ai);
      for (const intent of intents) {
        player.ai.sequence = Math.max(player.ai.sequence + 1, this.nextSequenceFor(player.id));
        this.enqueueCommand({
          version: PROTOCOL_VERSION,
          playerId: player.id,
          executeTick: this.state.tick + 1,
          sequence: player.ai.sequence,
          ...intent,
        } as Command);
      }
      // One strategic deliberation every two seconds avoids command spam;
      // individual units still react tactically every fixed tick.
      player.ai.nextThinkTick = this.state.tick + 40;
    }
  }

  private updateWeather(): void {
    this.state.weather.ticksRemaining -= 1;
    if (this.state.weather.ticksRemaining > 0) return;
    const rng = DeterministicRng.fromState(this.state.rngState);
    this.state.weather.type = this.state.weather.forecast;
    this.state.weather.cycle += 1;
    const baseIndex = WEATHER_SEQUENCE.indexOf(this.state.weather.type);
    const jump = 1 + rng.int(0, 2);
    this.state.weather.forecast =
      WEATHER_SEQUENCE[(baseIndex + jump) % WEATHER_SEQUENCE.length] ?? "clear";
    this.state.weather.ticksRemaining = 520 + rng.int(0, 360);
    this.state.rngState = rng.state;

    for (const player of this.state.players) {
      if (player.eliminated) continue;
      const hasAtlas = this.completedBuildings(player.id, "atlas").length > 0;
      if (!hasAtlas) continue;
      for (const law of this.selectedLawDefinitions()) {
        if (law.weather === this.state.weather.type) {
          this.addEvidence(
            player,
            law,
            1,
            `The Living Atlas correlated the arrival of ${this.state.weather.type} with a recurring world response.`,
          );
        }
      }
    }
  }

  private regenerateResources(): void {
    for (const node of this.state.nodes) {
      if (node.remaining >= node.maximum || node.regeneration <= 0) continue;
      let rate = node.regeneration;
      const ecologyLaw = this.lawByFamily("ecology");
      if (
        this.state.weather.type === "rain" &&
        ((ecologyLaw?.id === "hydrology-verdant-rain" && node.kind === "provisions") ||
          (ecologyLaw?.id === "hydrology-skywell" && node.kind === "insight"))
      ) {
        rate = periodicScale(
          rate,
          ecologyLaw.id === "hydrology-skywell" ? 145 : 150,
          100,
          this.state.tick + node.id,
        );
      }
      node.regenerationProgress += rate;
      if (node.regenerationProgress >= 100) {
        const amount = Math.trunc(node.regenerationProgress / 100);
        node.regenerationProgress %= 100;
        node.remaining = Math.min(node.maximum, node.remaining + amount);
      }
    }
  }

  private updateConstruction(): void {
    const contributions = new Map<number, { amount: number; playerId: number; position: Vec2 }>();
    for (const unit of this.units()) {
      if (unit.unitType !== "worker" || unit.order.kind !== "build") continue;
      const building = this.building(unit.order.buildingId);
      if (
        building === undefined ||
        building.ownerId !== unit.ownerId ||
        building.construction >= COMPLETE
      ) {
        this.finishOrder(unit);
        continue;
      }
      if (chebyshevDistance(unit.position, building.position) > 1) {
        this.moveUnitTowards(unit, building.position);
        continue;
      }
      const definition = BUILDING_DEFINITIONS[building.buildingType];
      let amount = Math.max(1, Math.trunc(COMPLETE / definition.buildTicks));
      const law = this.lawByFamily("material");
      const tile = this.tile(building.position);
      if (law?.id === "geology-deep-foundations" && tile?.terrain === "highland") {
        amount = periodicScale(amount, 120, 100, this.state.tick + building.id);
        if (this.state.tick % 80 === 0) {
          this.addEvidence(
            this.requirePlayer(unit.ownerId),
            law,
            1,
            "Highland foundations bound faster than the same stonework on ordinary ground.",
            building.position,
          );
        }
      }
      const existing = contributions.get(building.id);
      if (existing === undefined)
        contributions.set(building.id, {
          amount,
          playerId: unit.ownerId,
          position: building.position,
        });
      else existing.amount += amount;
    }

    for (const [buildingId, contribution] of [...contributions].sort((a, b) => a[0] - b[0])) {
      const building = this.building(buildingId);
      if (building === undefined) continue;
      building.construction = Math.min(COMPLETE, building.construction + contribution.amount);
      const maxHp = BUILDING_DEFINITIONS[building.buildingType].hp;
      building.hp = Math.max(building.hp, Math.trunc((maxHp * building.construction) / COMPLETE));
      if (building.construction >= COMPLETE) {
        building.hp = maxHp;
        for (const worker of this.units().filter(
          (unit) => unit.order.kind === "build" && unit.order.buildingId === building.id,
        )) {
          this.finishOrder(worker);
        }
      }
    }
  }

  private updateProduction(): void {
    for (const building of this.buildings()) {
      if (building.construction < COMPLETE || building.queue.length === 0) continue;
      const item = building.queue[0];
      if (item === undefined) continue;
      let rate = 1;
      const materialLaw = this.lawByFamily("material");
      if (
        materialLaw?.id === "geology-thermal-forge" &&
        this.hasTerrainNear(building.position, "geothermal", 5)
      ) {
        rate = periodicScale(1, 125, 100, this.state.tick + building.id);
        if (this.state.tick % 120 === 0) {
          this.addEvidence(
            this.requirePlayer(building.ownerId),
            materialLaw,
            1,
            "A workshop near a geothermal vent completed an intricate production stage ahead of schedule.",
            building.position,
          );
        }
      }
      item.progress += rate;
      if (item.progress < item.required) continue;

      if (item.kind === "epoch") {
        const player = this.requirePlayer(building.ownerId);
        if (item.targetEpoch !== undefined && item.targetEpoch > player.epoch)
          player.epoch = item.targetEpoch;
        building.queue.shift();
        continue;
      }
      if (item.unitType === undefined || this.state.entities.length >= MAX_ENTITIES) {
        building.queue.shift();
        continue;
      }
      const definition = UNIT_DEFINITIONS[item.unitType];
      if (
        this.population(building.ownerId) + definition.population >
        this.populationCap(building.ownerId)
      )
        continue;
      const spawn = this.findSpawnTile(building.position, building.rallyPoint);
      if (spawn === undefined) continue;
      const unit = createUnit(this.state.nextEntityId, building.ownerId, item.unitType, spawn);
      this.state.nextEntityId += 1;
      this.state.entities.push(unit);
      building.queue.shift();
      if (chebyshevDistance(spawn, building.rallyPoint) > 1) {
        unit.order = { kind: "move", target: { ...building.rallyPoint } };
      }
    }
    this.state.entities.sort((a, b) => a.id - b.id);
  }

  private updateSupplyAndCohesion(): void {
    if (this.state.tick % 20 !== 0) return;
    for (const unit of this.units()) {
      const supplied = this.isSupplied(unit);
      unit.supplied = supplied;
      const nearbyAllies = this.units().filter(
        (candidate) =>
          candidate.ownerId === unit.ownerId &&
          candidate.id !== unit.id &&
          candidate.unitType !== "worker" &&
          chebyshevDistance(candidate.position, unit.position) <= 3,
      ).length;
      let delta = supplied ? 18 : -14;
      if (nearbyAllies >= 2) delta += 12;
      else if (unit.unitType !== "worker") delta -= 8;
      const weatherLaw = this.lawByFamily("weather");
      if (
        weatherLaw?.id === "atmosphere-thermal-lift" &&
        this.state.weather.type === "heat" &&
        supplied
      ) {
        delta *= 2;
        if (this.state.tick % 100 === 0) {
          this.addEvidence(
            this.requirePlayer(unit.ownerId),
            weatherLaw,
            1,
            "A supplied formation recovered its cohesion unusually quickly in the heat.",
            unit.position,
          );
        }
      }
      unit.cohesion = clampInteger(unit.cohesion + delta, 0, COMPLETE);
    }
  }

  private updateUnits(): void {
    const damage = new Map<number, Array<{ sourceId: number; amount: number }>>();
    for (const unit of this.units()) {
      if (unit.attackCooldown > 0) unit.attackCooldown -= 1;
      const opportunistic =
        unit.attackCooldown === 0 ? this.nearestAttackableEnemy(unit) : undefined;
      if (opportunistic !== undefined && this.inAttackRange(unit, opportunistic)) {
        this.tryAttack(unit, opportunistic, damage);
        continue;
      }
      switch (unit.order.kind) {
        case "idle":
          break;
        case "move":
          if (chebyshevDistance(unit.position, unit.order.target) === 0) this.finishOrder(unit);
          else this.moveUnitTowards(unit, unit.order.target);
          break;
        case "attack": {
          const target = this.entity(unit.order.targetId);
          if (target === undefined || target.ownerId === unit.ownerId) {
            this.finishOrder(unit);
          } else if (!this.isEntityVisibleTo(target.id, unit.ownerId)) {
            this.finishOrder(unit);
          } else if (this.inAttackRange(unit, target)) {
            this.tryAttack(unit, target, damage);
          } else {
            this.moveUnitTowards(unit, target.position);
          }
          break;
        }
        case "gather":
          this.processGathering(unit);
          break;
        case "build":
          // Construction movement/contribution is handled as one simultaneous system.
          break;
      }
    }
    for (const [targetId, hits] of [...damage].sort((a, b) => a[0] - b[0])) {
      const target = this.entity(targetId);
      if (target === undefined) continue;
      const total = hits
        .sort((a, b) => a.sourceId - b.sourceId)
        .reduce((sum, hit) => sum + hit.amount, 0);
      target.hp -= total;
    }
  }

  private processGathering(unit: UnitState): void {
    if (unit.order.kind !== "gather" || unit.unitType !== "worker") return;
    const node = this.node(unit.order.nodeId);
    if (node === undefined || node.remaining <= 0) {
      this.finishOrder(unit);
      return;
    }
    if (chebyshevDistance(unit.position, node.position) > 1) {
      this.moveUnitTowards(unit, node.position);
      return;
    }
    let progress = 5;
    const ecologyLaw = this.lawByFamily("ecology");
    const affectedByRain =
      this.state.weather.type === "rain" &&
      ((ecologyLaw?.id === "hydrology-verdant-rain" && node.kind === "provisions") ||
        (ecologyLaw?.id === "hydrology-skywell" && node.kind === "insight"));
    if (affectedByRain && ecologyLaw !== undefined) {
      progress = periodicScale(
        progress,
        ecologyLaw.id === "hydrology-skywell" ? 145 : 150,
        100,
        this.state.tick + unit.id,
      );
    }
    if (unit.supplied) progress += 1;
    unit.gatherProgress += progress;
    if (unit.gatherProgress < 100) return;
    unit.gatherProgress -= 100;
    const amount = Math.min(node.remaining, 5);
    node.remaining -= amount;
    const player = this.requirePlayer(unit.ownerId);
    player.resources[node.kind] = Math.min(MAX_RESOURCE, player.resources[node.kind] + amount);
    if (affectedByRain && ecologyLaw !== undefined && this.state.tick % 40 < 20) {
      this.addEvidence(
        player,
        ecologyLaw,
        1,
        `${titleResource(node.kind)} yield changed consistently while rain crossed the deposit.`,
        node.position,
      );
    }
  }

  private tryAttack(
    attacker: UnitState,
    target: EntityState,
    damage: Map<number, Array<{ sourceId: number; amount: number }>>,
  ): void {
    if (attacker.attackCooldown > 0) return;
    const definition = UNIT_DEFINITIONS[attacker.unitType];
    const counterKey = target.category === "building" ? "building" : target.unitType;
    const counter = definition.counters[counterKey] ?? 100;
    let attack = definition.attack + (this.requirePlayer(attacker.ownerId).epoch - 1) * 2;
    attack = Math.trunc((attack * counter) / 100);
    attack = Math.trunc((attack * (700 + Math.trunc((attacker.cohesion * 3) / 10))) / 1000);
    if (!attacker.supplied && attacker.unitType !== "worker")
      attack = Math.trunc((attack * 82) / 100);
    if (attacker.formation === "wedge") attack = Math.trunc((attack * 115) / 100);
    else if (attacker.formation === "line") attack = Math.trunc((attack * 105) / 100);

    const materialLaw = this.lawByFamily("material");
    if (
      materialLaw?.id === "geology-resonant-heights" &&
      this.tile(attacker.position)?.terrain === "highland"
    ) {
      attack = Math.trunc((attack * 120) / 100);
      this.addEvidence(
        this.requirePlayer(attacker.ownerId),
        materialLaw,
        1,
        "An attack released a second resonant impulse from high ground.",
        attacker.position,
      );
    }
    const armor = this.effectiveArmor(target, attacker);
    const amount = Math.max(1, attack - armor);
    const events = damage.get(target.id) ?? [];
    events.push({ sourceId: attacker.id, amount });
    damage.set(target.id, events);
    attacker.attackCooldown = definition.cooldown;

    const weatherLaw = this.lawByFamily("weather");
    if (
      weatherLaw?.id === "atmosphere-veiled-arcs" &&
      this.state.weather.type === "mist" &&
      attacker.unitType === "skirmisher"
    ) {
      this.addEvidence(
        this.requirePlayer(attacker.ownerId),
        weatherLaw,
        1,
        "A skirmisher's arc remained coherent beyond the ordinary mist limit.",
        attacker.position,
      );
    }
  }

  private effectiveArmor(target: EntityState, attacker?: UnitState): number {
    let armor =
      target.category === "unit"
        ? UNIT_DEFINITIONS[target.unitType].armor + (this.requirePlayer(target.ownerId).epoch - 1)
        : BUILDING_DEFINITIONS[target.buildingType].armor;
    if (target.category === "unit") {
      if (target.formation === "hold") armor += 5;
      if (target.formation === "wedge") armor = Math.max(0, armor - 2);
      if (
        target.formation === "loose" &&
        (attacker?.unitType === "skirmisher" || attacker?.unitType === "siege")
      )
        armor += 4;
      armor +=
        TERRAIN_DEFINITIONS[this.tile(target.position)?.terrain ?? "grass"].defense > 0 ? 2 : 0;
    } else {
      const law = this.lawByFamily("material");
      if (
        law?.id === "geology-deep-foundations" &&
        this.tile(target.position)?.terrain === "highland"
      ) {
        armor = Math.trunc((armor * 120) / 100) + 1;
      }
    }
    return Math.max(0, armor);
  }

  private moveUnitTowards(unit: UnitState, rawTarget: Vec2): void {
    const target = this.clampPosition(rawTarget);
    if (chebyshevDistance(unit.position, target) === 0) return;
    let speed = UNIT_DEFINITIONS[unit.unitType].speed;
    if (!unit.supplied && unit.unitType !== "worker")
      speed = Math.max(1, Math.trunc((speed * 80) / 100));
    if (unit.formation === "hold") speed = Math.max(1, Math.trunc((speed * 60) / 100));
    const weatherLaw = this.lawByFamily("weather");
    if (
      weatherLaw?.id === "atmosphere-gale-lanes" &&
      this.state.weather.type === "gale" &&
      (unit.unitType === "scout" || unit.unitType === "rider")
    ) {
      speed = Math.max(1, Math.trunc((speed * 125) / 100));
      if (this.state.tick % 60 === 0) {
        this.addEvidence(
          this.requirePlayer(unit.ownerId),
          weatherLaw,
          1,
          "A fast formation entered a stable corridor inside the gale.",
          unit.position,
        );
      }
    }
    unit.movementProgress += speed;
    // Every terrain cost is at least 100. Avoid path search on ticks where a
    // unit cannot possibly enter its next cell.
    if (unit.movementProgress < 100) return;
    const next = this.findNextStep(unit.position, target);
    if (next === undefined) return;
    let cost = TERRAIN_DEFINITIONS[this.tile(next)?.terrain ?? "grass"].movementCost;
    const ecologyLaw = this.lawByFamily("ecology");
    if (
      ecologyLaw?.id === "hydrology-siltways" &&
      this.state.weather.type === "rain" &&
      unit.formation === "loose"
    ) {
      cost = Math.min(cost, 100);
      if (this.state.tick % 80 === 0) {
        this.addEvidence(
          this.requirePlayer(unit.ownerId),
          ecologyLaw,
          1,
          "A loose formation flowed across saturated ground without the expected drag.",
          unit.position,
        );
      }
    }
    if (unit.movementProgress < cost) return;
    unit.movementProgress -= cost;
    unit.position = next;
  }

  private findNextStep(from: Vec2, target: Vec2): Vec2 | undefined {
    const width = this.state.config.mapWidth;
    const destination = this.nearestPassablePosition(target);
    if (destination === undefined) return undefined;
    const field = this.pathField(destination);
    const currentDistance = field[tileIndex(from, width)] ?? -1;
    if (currentDistance <= 0) return undefined;
    return orderedNeighbors(from)
      .filter((position) => this.isWalkableStep(from, position))
      .filter((position) => {
        const distance = field[tileIndex(position, width)] ?? -1;
        return distance >= 0 && distance < currentDistance;
      })
      .sort(
        (a, b) =>
          (field[tileIndex(a, width)] ?? -1) - (field[tileIndex(b, width)] ?? -1) ||
          TERRAIN_DEFINITIONS[this.tile(a)?.terrain ?? "grass"].movementCost -
            TERRAIN_DEFINITIONS[this.tile(b)?.terrain ?? "grass"].movementCost ||
          tileIndex(a, width) - tileIndex(b, width),
      )[0];
  }

  private pathField(target: Vec2): Int32Array {
    const { width } = dimensions(this.state);
    const key = `${target.x},${target.y}`;
    const cached = this.pathFields.get(key);
    if (cached !== undefined) return cached;
    const distances = new Int32Array(this.state.tiles.length);
    distances.fill(-1);
    const queue: Vec2[] = [{ ...target }];
    distances[tileIndex(target, width)] = 0;
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const current = queue[cursor];
      if (current === undefined) continue;
      const nextDistance = (distances[tileIndex(current, width)] ?? 0) + 1;
      for (const neighbor of orderedNeighbors(current)) {
        const index = tileIndex(neighbor, width);
        if (index < 0 || index >= distances.length || distances[index] !== -1) continue;
        if (!this.isWalkableStep(current, neighbor)) continue;
        distances[index] = nextDistance;
        queue.push(neighbor);
      }
    }
    if (this.pathFields.size >= 128) this.pathFields.clear();
    this.pathFields.set(key, distances);
    return distances;
  }

  private nearestPassablePosition(target: Vec2): Vec2 | undefined {
    const tile = this.tile(target);
    if (tile !== undefined && TERRAIN_DEFINITIONS[tile.terrain].passable) return target;
    const width = this.state.config.mapWidth;
    let best: Vec2 | undefined;
    for (let index = 0; index < this.state.tiles.length; index += 1) {
      const candidateTile = this.state.tiles[index];
      if (candidateTile === undefined || !TERRAIN_DEFINITIONS[candidateTile.terrain].passable)
        continue;
      const candidate = { x: index % width, y: Math.trunc(index / width) };
      if (
        best === undefined ||
        chebyshevDistance(candidate, target) < chebyshevDistance(best, target) ||
        (chebyshevDistance(candidate, target) === chebyshevDistance(best, target) &&
          index < tileIndex(best, width))
      ) {
        best = candidate;
      }
    }
    return best;
  }

  private isWalkableStep(from: Vec2, to: Vec2): boolean {
    const { width, height } = dimensions(this.state);
    if (!inBounds(to, width, height)) return false;
    const tile = this.tile(to);
    if (tile === undefined || !TERRAIN_DEFINITIONS[tile.terrain].passable) return false;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    if (dx !== 0 && dy !== 0) {
      const horizontal = this.tile({ x: from.x + dx, y: from.y });
      const vertical = this.tile({ x: from.x, y: from.y + dy });
      if (
        horizontal === undefined ||
        vertical === undefined ||
        !TERRAIN_DEFINITIONS[horizontal.terrain].passable ||
        !TERRAIN_DEFINITIONS[vertical.terrain].passable
      )
        return false;
    }
    return true;
  }

  private updateVisibility(): void {
    const { width, height } = dimensions(this.state);
    for (const player of this.state.players) {
      player.visible.fill(0);
      if (player.eliminated) continue;
      const observers = this.state.entities
        .filter((entity) => entity.ownerId === player.id)
        .sort((a, b) => a.id - b.id);
      for (const observer of observers) {
        if (observer.category === "building" && observer.construction < COMPLETE) continue;
        let vision =
          observer.category === "unit"
            ? UNIT_DEFINITIONS[observer.unitType].vision
            : BUILDING_DEFINITIONS[observer.buildingType].vision;
        if (this.state.weather.type === "mist") {
          vision = Math.max(
            2,
            vision - (observer.category === "unit" && observer.unitType === "scout" ? 1 : 3),
          );
        }
        if (this.tile(observer.position)?.terrain === "highland") vision += 1;
        for (
          let y = Math.max(0, observer.position.y - vision);
          y <= Math.min(height - 1, observer.position.y + vision);
          y += 1
        ) {
          for (
            let x = Math.max(0, observer.position.x - vision);
            x <= Math.min(width - 1, observer.position.x + vision);
            x += 1
          ) {
            const position = { x, y };
            if (chebyshevDistance(observer.position, position) > vision) continue;
            const index = tileIndex(position, width);
            player.visible[index] = 1;
            player.explored[index] = 1;
          }
        }
      }
      for (const node of this.state.nodes) {
        if (player.visible[tileIndex(node.position, width)] === 1) {
          player.observedResources[String(node.id)] = node.remaining;
        }
      }
    }
  }

  private updateVictory(): void {
    const activePlayers = this.state.players.filter((player) => !player.eliminated);
    for (const player of activePlayers) {
      const hasCitadel = this.completedBuildings(player.id, "citadel").length > 0;
      if (!hasCitadel) player.eliminated = true;
    }
    const survivors = this.state.players.filter((player) => !player.eliminated);
    if (this.routeEnabled("conquest") && survivors.length === 1 && this.state.players.length > 1) {
      const winner = survivors[0];
      if (winner !== undefined) {
        this.endMatch(winner.id, "conquest", `${winner.name} destroyed every rival command seat.`);
        return;
      }
    }

    if (this.routeEnabled("convergence")) {
      const objectives = this.objectiveControl();
      for (const player of survivors) {
        const controlled = objectives.filter(
          (objective) => objective.controllerId === player.id && !objective.contested,
        ).length;
        player.convergenceTicks =
          controlled >= 2 ? player.convergenceTicks + 1 : Math.max(0, player.convergenceTicks - 2);
        if (player.convergenceTicks >= CONVERGENCE_REQUIRED_TICKS) {
          this.endMatch(player.id, "convergence", `${player.name} synchronized every world nexus.`);
          return;
        }
      }
    }

    if (this.routeEnabled("horizon")) {
      for (const player of survivors) {
        const beacon = this.completedBuildings(player.id, "beacon")[0];
        player.horizonTicks = beacon === undefined ? 0 : player.horizonTicks + 1;
        if (player.horizonTicks >= HORIZON_REQUIRED_TICKS) {
          this.endMatch(
            player.id,
            "horizon",
            `${player.name} defended a completed Horizon project.`,
          );
          return;
        }
      }
    }

    if (this.state.tick >= this.state.config.maxTicks) {
      this.state.victory = {
        ended: true,
        route: "draw",
        endedTick: this.state.tick,
        message: "The safety horizon closed without a completed victory route.",
      };
    }
  }

  private endMatch(playerId: number, route: VictoryRoute | "draw", message: string): void {
    this.state.victory = {
      ended: true,
      winnerId: playerId,
      route,
      endedTick: this.state.tick,
      message,
    };
  }

  private removeDestroyedEntities(): void {
    const destroyed = new Set(
      this.state.entities.filter((entity) => entity.hp <= 0).map((entity) => entity.id),
    );
    if (destroyed.size === 0) return;
    this.state.entities = this.state.entities.filter((entity) => !destroyed.has(entity.id));
    for (const unit of this.units()) {
      if (unit.order.kind === "attack" && destroyed.has(unit.order.targetId))
        this.finishOrder(unit);
      else if (unit.order.kind === "build" && destroyed.has(unit.order.buildingId))
        this.finishOrder(unit);
    }
  }

  private buildSnapshot(
    playerId: PlayerId | undefined,
    omniscient: boolean,
    stateHash: string,
  ): GameSnapshot {
    const perspective = playerId === undefined ? undefined : this.player(playerId);
    const { width, height } = dimensions(this.state);
    const isVisible = (position: Vec2): boolean =>
      omniscient ||
      perspective === undefined ||
      perspective.visible[tileIndex(position, width)] === 1;
    const isExplored = (position: Vec2): boolean =>
      omniscient ||
      perspective === undefined ||
      perspective.explored[tileIndex(position, width)] === 1;

    const terrain: TerrainSnapshot[] = this.state.tiles.map((tile, index) => {
      const position = { x: index % width, y: Math.trunc(index / width) };
      const explored = isExplored(position);
      const visible = isVisible(position);
      const publicTerrain = explored ? tile.terrain : "unknown";
      return {
        index,
        position,
        terrain: publicTerrain,
        elevation: explored ? tile.elevation : 0,
        movementCost: TERRAIN_DEFINITIONS[publicTerrain].movementCost,
        passable: TERRAIN_DEFINITIONS[publicTerrain].passable,
        explored,
        visible,
      };
    });

    const entities: EntitySnapshot[] = [];
    for (const entity of this.state.entities) {
      const own = perspective?.id === entity.ownerId;
      const visible = omniscient || perspective === undefined || own || isVisible(entity.position);
      if (!visible) continue;
      if (entity.category === "unit") entities.push(this.unitSnapshot(entity, visible));
      else entities.push(this.buildingSnapshot(entity, visible));
    }

    const resourceNodes: ResourceNodeSnapshot[] = [];
    for (const node of this.state.nodes) {
      if (!isExplored(node.position)) continue;
      const visible = isVisible(node.position);
      const remembered = perspective?.observedResources[String(node.id)];
      const remaining =
        omniscient || perspective === undefined || visible ? node.remaining : (remembered ?? 0);
      resourceNodes.push({
        id: node.id,
        kind: node.kind,
        position: { ...node.position },
        remaining,
        maximum: node.maximum,
        visible,
      });
    }

    const players = this.state.players.map((player) =>
      this.playerSnapshot(player, perspective, omniscient, entities),
    );
    const fullLawKnowledge = perspective === undefined || omniscient;
    const laws: CausalLawSnapshot[] = this.selectedLawDefinitions().map((law) => {
      const evidence = fullLawKnowledge
        ? law.evidenceRequired
        : (perspective.evidence[law.id] ?? 0);
      return publicLawSnapshot(
        law,
        evidence,
        evidence >= law.evidenceRequired,
        fullLawKnowledge ? law.id : publicLawSlotId(law.family),
      );
    });
    const atlas =
      perspective === undefined || omniscient
        ? this.state.players
            .flatMap((player) => player.atlas)
            .sort((a, b) => a.tick - b.tick || compareOrdinal(a.lawId, b.lawId))
            .slice(-96)
        : perspective.atlas.map((entry) => ({
            ...cloneJson(entry),
            lawId: publicLawSlotId(entry.family),
          }));

    return {
      version: PROTOCOL_VERSION,
      tick: this.state.tick,
      seed: this.state.config.seed,
      width,
      height,
      ticksPerSecond: TICKS_PER_SECOND,
      victoryRoutes: [...this.state.config.victoryRoutes],
      terrain,
      entities,
      resourceNodes,
      players,
      weather: {
        type: this.state.weather.type,
        cycle: this.state.weather.cycle,
        ticksRemaining: this.state.weather.ticksRemaining,
        forecast: this.state.weather.forecast,
        forecastConfidence:
          perspective === undefined ||
          omniscient ||
          this.completedBuildings(perspective.id, "atlas").length > 0
            ? 100
            : 65,
      },
      laws,
      atlas,
      objectives: this.objectiveSnapshots(perspective, omniscient),
      victory: cloneJson(this.state.victory),
      stateHash,
    };
  }

  private unitSnapshot(unit: UnitState, visible: boolean): UnitSnapshot {
    const definition = UNIT_DEFINITIONS[unit.unitType];
    return {
      category: "unit",
      id: unit.id,
      ownerId: unit.ownerId,
      unitType: unit.unitType,
      position: { ...unit.position },
      hp: unit.hp,
      maxHp: definition.hp,
      attack: definition.attack + (this.requirePlayer(unit.ownerId).epoch - 1) * 2,
      armor: this.effectiveArmor(unit),
      speed: definition.speed,
      vision: definition.vision,
      formation: unit.formation,
      cohesion: unit.cohesion,
      supplied: unit.supplied,
      order: cloneJson(unit.order),
      visible,
    };
  }

  private buildingSnapshot(building: BuildingState, visible: boolean): BuildingSnapshot {
    const definition = BUILDING_DEFINITIONS[building.buildingType];
    return {
      category: "building",
      id: building.id,
      ownerId: building.ownerId,
      buildingType: building.buildingType,
      position: { ...building.position },
      hp: building.hp,
      maxHp: definition.hp,
      construction: building.construction,
      queue: building.queue.map((item) => ({
        kind: item.kind,
        ...(item.unitType === undefined ? {} : { unitType: item.unitType }),
        progress: item.progress,
        required: item.required,
      })),
      rallyPoint: { ...building.rallyPoint },
      visible,
    };
  }

  private playerSnapshot(
    player: PlayerState,
    perspective: PlayerState | undefined,
    omniscient: boolean,
    visibleEntities: EntitySnapshot[],
  ): PlayerSnapshot {
    const privateInfo = omniscient || perspective === undefined || perspective.id === player.id;
    const visibleOwned = visibleEntities.filter((entity) => entity.ownerId === player.id);
    const estimatedEpoch = privateInfo
      ? player.epoch
      : visibleOwned.reduce<Epoch>((epoch, entity) => {
          const required =
            entity.category === "unit"
              ? UNIT_DEFINITIONS[entity.unitType].epoch
              : BUILDING_DEFINITIONS[entity.buildingType].epoch;
          return required > epoch ? required : epoch;
        }, 1);
    const resources = privateInfo ? cloneJson(player.resources) : emptyStockpile();
    return {
      id: player.id,
      name: player.name,
      controller: player.controller,
      ...(player.ai === undefined ? {} : { doctrine: player.ai.doctrine }),
      color: player.color,
      team: player.team,
      resources,
      epoch: estimatedEpoch,
      population: privateInfo
        ? this.population(player.id)
        : visibleOwned.filter((entity) => entity.category === "unit").length,
      populationCap: privateInfo ? this.populationCap(player.id) : 0,
      score: privateInfo ? this.score(player.id) : this.visibleScore(visibleOwned),
      eliminated: player.eliminated,
      convergenceTicks: privateInfo ? player.convergenceTicks : 0,
      horizonTicks: privateInfo ? player.horizonTicks : 0,
      discoveries: privateInfo ? this.discoveries(player.id) : 0,
    };
  }

  private objectivePositions(): Vec2[] {
    const { width, height } = dimensions(this.state);
    const x = Math.trunc(width / 2);
    return [
      { x, y: 6 },
      { x, y: Math.trunc(height / 2) },
      { x, y: height - 7 },
    ];
  }

  private objectiveControl(): Array<{
    id: number;
    position: Vec2;
    controllerId?: number;
    contested: boolean;
  }> {
    return this.objectivePositions().map((position, index) => {
      const owners = new Set(
        this.units()
          .filter(
            (unit) =>
              unit.unitType !== "worker" &&
              !this.requirePlayer(unit.ownerId).eliminated &&
              chebyshevDistance(unit.position, position) <= 2,
          )
          .map((unit) => unit.ownerId),
      );
      const values = [...owners].sort((a, b) => a - b);
      return {
        id: index + 1,
        position,
        ...(values.length === 1 && values[0] !== undefined ? { controllerId: values[0] } : {}),
        contested: values.length > 1,
      };
    });
  }

  private objectiveSnapshots(
    perspective: PlayerState | undefined,
    omniscient: boolean,
  ): WorldObjectiveSnapshot[] {
    const width = this.state.config.mapWidth;
    return this.objectiveControl().map((objective) => {
      const visible =
        omniscient ||
        perspective === undefined ||
        perspective.visible[tileIndex(objective.position, width)] === 1;
      return {
        id: objective.id,
        position: { ...objective.position },
        visible,
        ...(visible && objective.controllerId !== undefined
          ? { controllerId: objective.controllerId }
          : {}),
        ...(visible ? { contested: objective.contested } : {}),
        progress:
          visible && objective.controllerId !== undefined
            ? this.requirePlayer(objective.controllerId).convergenceTicks
            : 0,
        requiredTicks: CONVERGENCE_REQUIRED_TICKS,
      };
    });
  }

  private addEvidence(
    player: PlayerState,
    law: CausalLawDefinition,
    baseStrength: number,
    observation: string,
    position?: Vec2,
  ): void {
    const current = player.evidence[law.id] ?? 0;
    if (current >= law.evidenceRequired) return;
    const multiplier = this.completedBuildings(player.id, "atlas").length > 0 ? 2 : 1;
    const strength = Math.max(1, baseStrength * multiplier);
    player.evidence[law.id] = Math.min(law.evidenceRequired, current + strength);
    const entry: AtlasEvidenceSnapshot = {
      tick: this.state.tick,
      lawId: law.id,
      family: law.family,
      observation,
      strength,
      ...(position === undefined ? {} : { position: { ...position } }),
    };
    player.atlas.push(entry);
    if (player.atlas.length > 64) player.atlas.splice(0, player.atlas.length - 64);
  }

  private inAttackRange(attacker: UnitState, target: EntityState): boolean {
    let range = UNIT_DEFINITIONS[attacker.unitType].range;
    const weatherLaw = this.lawByFamily("weather");
    if (
      weatherLaw?.id === "atmosphere-veiled-arcs" &&
      this.state.weather.type === "mist" &&
      attacker.unitType === "skirmisher"
    )
      range += 1;
    return chebyshevDistance(attacker.position, target.position) <= range;
  }

  private nearestAttackableEnemy(unit: UnitState): EntityState | undefined {
    if (unit.unitType === "worker" && unit.order.kind !== "attack") return undefined;
    // A deliberately moving siege column keeps its objective while escorts
    // screen incidental contacts; explicit attack orders still engage normally.
    if (unit.unitType === "siege" && unit.order.kind === "move") return undefined;
    const candidates = this.state.entities
      .filter(
        (entity) =>
          entity.ownerId !== unit.ownerId &&
          !this.requirePlayer(entity.ownerId).eliminated &&
          this.isEntityVisibleTo(entity.id, unit.ownerId) &&
          chebyshevDistance(entity.position, unit.position) <=
            UNIT_DEFINITIONS[unit.unitType].range,
      )
      .sort(
        (a, b) =>
          chebyshevDistance(unit.position, a.position) -
            chebyshevDistance(unit.position, b.position) ||
          a.hp - b.hp ||
          a.id - b.id,
      );
    return candidates[0];
  }

  private isSupplied(unit: UnitState): boolean {
    if (unit.unitType === "worker") return true;
    return this.buildings().some((building) => {
      if (building.ownerId !== unit.ownerId || building.construction < COMPLETE) return false;
      const radius = BUILDING_DEFINITIONS[building.buildingType].supplyRadius;
      return radius > 0 && chebyshevDistance(building.position, unit.position) <= radius;
    });
  }

  private finishOrder(unit: UnitState): void {
    const next = unit.queuedOrders.shift();
    unit.order = next === undefined ? { kind: "idle" } : next;
    unit.gatherProgress = 0;
  }

  private findSpawnTile(origin: Vec2, rally: Vec2): Vec2 | undefined {
    const candidates: Vec2[] = [origin, ...orderedNeighbors(origin)];
    return candidates
      .filter(
        (position) =>
          this.tile(position) !== undefined &&
          TERRAIN_DEFINITIONS[this.tile(position)?.terrain ?? "water"].passable,
      )
      .sort(
        (a, b) =>
          chebyshevDistance(a, rally) - chebyshevDistance(b, rally) ||
          tileIndex(a, this.state.config.mapWidth) - tileIndex(b, this.state.config.mapWidth),
      )[0];
  }

  private hasTerrainNear(origin: Vec2, terrain: TileState["terrain"], radius: number): boolean {
    const { width, height } = dimensions(this.state);
    for (
      let y = Math.max(0, origin.y - radius);
      y <= Math.min(height - 1, origin.y + radius);
      y += 1
    ) {
      for (
        let x = Math.max(0, origin.x - radius);
        x <= Math.min(width - 1, origin.x + radius);
        x += 1
      ) {
        if (
          chebyshevDistance(origin, { x, y }) <= radius &&
          this.tile({ x, y })?.terrain === terrain
        )
          return true;
      }
    }
    return false;
  }

  private isBuildable(position: Vec2, playerId: number): boolean {
    const tile = this.tile(position);
    const player = this.player(playerId);
    if (
      tile === undefined ||
      player === undefined ||
      player.explored[tileIndex(position, this.state.config.mapWidth)] !== 1 ||
      !TERRAIN_DEFINITIONS[tile.terrain].passable
    )
      return false;
    return !this.buildings().some(
      (building) => chebyshevDistance(building.position, position) <= 1,
    );
  }

  private clampPosition(position: Vec2): Vec2 {
    return {
      x: clampInteger(position.x, 0, this.state.config.mapWidth - 1),
      y: clampInteger(position.y, 0, this.state.config.mapHeight - 1),
    };
  }

  private isEntityVisibleTo(entityId: number, playerId: number): boolean {
    const entity = this.entity(entityId);
    const player = this.player(playerId);
    if (entity === undefined || player === undefined) return false;
    if (entity.ownerId === playerId) return true;
    return player.visible[tileIndex(entity.position, this.state.config.mapWidth)] === 1;
  }

  private isNodeKnownTo(nodeId: number, playerId: number): boolean {
    const node = this.node(nodeId);
    const player = this.player(playerId);
    if (node === undefined || player === undefined) return false;
    return player.explored[tileIndex(node.position, this.state.config.mapWidth)] === 1;
  }

  private selectedLawDefinitions(): CausalLawDefinition[] {
    const definitions: CausalLawDefinition[] = [];
    for (const selected of this.state.laws) {
      const definition = CAUSAL_LAWS[selected.family].find(
        (candidate) => candidate.id === selected.id,
      );
      if (definition !== undefined) definitions.push(definition);
    }
    return definitions;
  }

  private lawByFamily(family: "material" | "weather" | "ecology"): CausalLawDefinition | undefined {
    return this.selectedLawDefinitions().find((law) => law.family === family);
  }

  private routeEnabled(route: VictoryRoute): boolean {
    return this.state.config.victoryRoutes.includes(route);
  }

  private population(playerId: number): number {
    return this.units()
      .filter((unit) => unit.ownerId === playerId)
      .reduce((sum, unit) => sum + UNIT_DEFINITIONS[unit.unitType].population, 0);
  }

  private queuedPopulation(playerId: number): number {
    return this.buildings()
      .filter((building) => building.ownerId === playerId)
      .flatMap((building) => building.queue)
      .reduce(
        (sum, item) =>
          sum + (item.unitType === undefined ? 0 : UNIT_DEFINITIONS[item.unitType].population),
        0,
      );
  }

  private populationCap(playerId: number): number {
    return this.buildings()
      .filter((building) => building.ownerId === playerId && building.construction >= COMPLETE)
      .reduce(
        (sum, building) => sum + BUILDING_DEFINITIONS[building.buildingType].populationCap,
        0,
      );
  }

  private score(playerId: number): number {
    const player = this.requirePlayer(playerId);
    const entityScore = this.state.entities
      .filter((entity) => entity.ownerId === playerId)
      .reduce((sum, entity) => {
        if (entity.category === "building") return sum + Math.trunc(entity.hp / 5) + 70;
        const definition = UNIT_DEFINITIONS[entity.unitType];
        return sum + entity.hp + definition.attack * 4 + definition.armor * 8;
      }, 0);
    const resources = Object.values(player.resources).reduce((sum, value) => sum + value, 0);
    return (
      entityScore +
      Math.trunc(resources / 4) +
      player.epoch * 400 +
      this.discoveries(playerId) * 180
    );
  }

  private visibleScore(entities: EntitySnapshot[]): number {
    return entities.reduce(
      (sum, entity) => sum + entity.hp + (entity.category === "building" ? 70 : 25),
      0,
    );
  }

  private discoveries(playerId: number): number {
    const player = this.requirePlayer(playerId);
    return this.selectedLawDefinitions().filter(
      (law) => (player.evidence[law.id] ?? 0) >= law.evidenceRequired,
    ).length;
  }

  private units(): UnitState[] {
    return this.state.entities.filter((entity): entity is UnitState => entity.category === "unit");
  }

  private buildings(): BuildingState[] {
    return this.state.entities.filter(
      (entity): entity is BuildingState => entity.category === "building",
    );
  }

  private completedBuildings(playerId: number, type?: BuildingType): BuildingState[] {
    return this.buildings().filter(
      (building) =>
        building.ownerId === playerId &&
        building.construction >= COMPLETE &&
        (type === undefined || building.buildingType === type),
    );
  }

  private player(id: number): PlayerState | undefined {
    return this.state.players.find((player) => player.id === id);
  }

  private requirePlayer(id: number): PlayerState {
    const player = this.player(id);
    if (player === undefined) throw new Error(`Missing player ${id}`);
    return player;
  }

  private entity(id: number): EntityState | undefined {
    return this.state.entities.find((entity) => entity.id === id);
  }

  private ownedUnit(id: number, playerId: number): UnitState | undefined {
    const entity = this.entity(id);
    return entity?.category === "unit" && entity.ownerId === playerId ? entity : undefined;
  }

  private building(id: number): BuildingState | undefined {
    const entity = this.entity(id);
    return entity?.category === "building" ? entity : undefined;
  }

  private ownedBuilding(id: number, playerId: number): BuildingState | undefined {
    const building = this.building(id);
    return building?.ownerId === playerId ? building : undefined;
  }

  private node(id: number): ResourceNodeState | undefined {
    return this.state.nodes.find((node) => node.id === id);
  }

  private tile(position: Vec2): TileState | undefined {
    if (!inBounds(position, this.state.config.mapWidth, this.state.config.mapHeight))
      return undefined;
    return this.state.tiles[tileIndex(position, this.state.config.mapWidth)];
  }

  private nextSequenceFor(playerId: number): number {
    const player = this.player(playerId);
    if (player === undefined) return 1;
    return (
      Math.max(
        player.lastSequence,
        player.ai?.sequence ?? 0,
        ...this.state.pendingCommands
          .filter((command) => command.playerId === playerId)
          .map((command) => command.sequence),
      ) + 1
    );
  }
}

function createInitialState(rawConfig: GameConfig): SimulationState {
  const config = normalizeConfig(rawConfig);
  const world = generateFairWorld(
    config.seed,
    config.mapWidth,
    config.mapHeight,
    config.players.length,
  );
  const tileCount = config.mapWidth * config.mapHeight;
  const players: PlayerState[] = config.players.map((setup, index) => {
    const spawn = world.spawns[index] ?? world.spawns[0] ?? { x: 4, y: 4 };
    return {
      id: setup.id,
      name: setup.name,
      controller: setup.controller,
      color: setup.color,
      team: setup.team,
      resources: startingStockpile(),
      epoch: 1,
      eliminated: false,
      convergenceTicks: 0,
      horizonTicks: 0,
      evidence: {},
      atlas: [],
      visible: new Array<number>(tileCount).fill(0),
      explored: new Array<number>(tileCount).fill(0),
      observedResources: {},
      lastSequence: 0,
      ...(setup.controller === "ai"
        ? { ai: createInitialAIState(spawn, config.mapWidth, config.mapHeight, setup.doctrine) }
        : {}),
    };
  });

  const entities: EntityState[] = [];
  let nextEntityId = 1;
  for (let index = 0; index < players.length; index += 1) {
    const player = players[index];
    const spawn = world.spawns[index];
    if (player === undefined || spawn === undefined) continue;
    entities.push({
      category: "building",
      id: nextEntityId,
      ownerId: player.id,
      buildingType: "citadel",
      position: { ...spawn },
      hp: BUILDING_DEFINITIONS.citadel.hp,
      construction: COMPLETE,
      queue: [],
      rallyPoint: { x: spawn.x + Math.sign(config.mapWidth / 2 - spawn.x) * 2, y: spawn.y },
    });
    nextEntityId += 1;
    const unitOffsets: Vec2[] = [
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
      { x: -1, y: 1 },
      { x: -1, y: 0 },
    ];
    for (const offset of unitOffsets) {
      entities.push(
        createUnit(nextEntityId, player.id, "worker", {
          x: spawn.x + offset.x,
          y: spawn.y + offset.y,
        }),
      );
      nextEntityId += 1;
    }
    entities.push(createUnit(nextEntityId, player.id, "scout", { x: spawn.x, y: spawn.y - 1 }));
    nextEntityId += 1;
  }

  const rng = new DeterministicRng(config.seed ^ 0xa511e9b3);
  const families = ["material", "weather", "ecology"] as const;
  const laws = families.map((family, index) => {
    const candidates = CAUSAL_LAWS[family];
    const selected =
      candidates[coordinateHash(config.seed, index, candidates.length, 311) % candidates.length];
    if (selected === undefined) throw new Error(`No law for ${family}`);
    return { id: selected.id, family };
  });
  const initialWeatherIndex = rng.int(0, WEATHER_SEQUENCE.length);
  const initialWeather = WEATHER_SEQUENCE[initialWeatherIndex] ?? "clear";
  const forecast = WEATHER_SEQUENCE[(initialWeatherIndex + 1) % WEATHER_SEQUENCE.length] ?? "rain";

  return {
    config,
    originalConfig: denormalizeConfig(config),
    tick: 0,
    rngState: rng.state,
    nextEntityId,
    nextNodeId: world.nextNodeId,
    tiles: world.tiles,
    nodes: world.nodes,
    entities: entities.sort((a, b) => a.id - b.id),
    players,
    laws,
    weather: { type: initialWeather, cycle: 0, ticksRemaining: 620, forecast },
    victory: { ended: false },
    pendingCommands: [],
    replayCommands: [],
  };
}

function normalizeConfig(raw: GameConfig): NormalizedConfig {
  const seed = normalizeSeed(raw.seed);
  const mapWidth = clampInteger(raw.mapWidth ?? 48, 32, 80);
  const mapHeight = clampInteger(raw.mapHeight ?? 36, 24, 60);
  const suppliedPlayers = raw.players?.slice(0, 4) ?? [
    { id: 1, name: "Wayfarer", controller: "human" as const },
    { id: 2, name: "The Unwritten", controller: "ai" as const },
  ];
  const seen = new Set<number>();
  const players = suppliedPlayers.map((player, index) => {
    const id =
      Number.isInteger(player.id) && player.id > 0 && !seen.has(player.id) ? player.id : index + 1;
    if (seen.has(id)) throw new Error("Player ids must be unique");
    seen.add(id);
    return {
      id,
      name: String(player.name || `Player ${index + 1}`).slice(0, 48),
      controller: player.controller,
      doctrine: normalizeDoctrine(player.doctrine),
      color: clampInteger(player.color ?? DEFAULT_COLORS[index] ?? 0xffffff, 0, 0xffffff),
      team: clampInteger(player.team ?? id, 1, 16),
    };
  });
  if (players.length < 2) throw new Error("Axiarch requires at least two players");
  const victoryRoutes = [
    ...new Set(raw.victoryRoutes ?? ["conquest", "convergence", "horizon"]),
  ].filter(
    (route): route is VictoryRoute =>
      route === "conquest" || route === "convergence" || route === "horizon",
  );
  return {
    seed,
    mapWidth,
    mapHeight,
    players,
    maxTicks: clampInteger(raw.maxTicks ?? DEFAULT_MAX_TICKS, 1_200, TICKS_PER_SECOND * 60 * 90),
    victoryRoutes: victoryRoutes.length === 0 ? ["conquest"] : victoryRoutes,
  };
}

function denormalizeConfig(config: NormalizedConfig): GameConfig {
  return {
    seed: config.seed,
    mapWidth: config.mapWidth,
    mapHeight: config.mapHeight,
    players: config.players.map((player) => ({
      id: player.id,
      name: player.name,
      controller: player.controller,
      color: player.color,
      team: player.team,
      ...(player.controller === "ai" ? { doctrine: player.doctrine } : {}),
    })),
    maxTicks: config.maxTicks,
    victoryRoutes: [...config.victoryRoutes],
  };
}

function normalizeDoctrine(value: AIDoctrine | undefined): AIDoctrine {
  return value === "raider" ||
    value === "fortress" ||
    value === "investigator" ||
    value === "expansionist" ||
    value === "adaptive"
    ? value
    : "adaptive";
}

function createUnit(id: number, ownerId: number, unitType: UnitType, position: Vec2): UnitState {
  return {
    category: "unit",
    id,
    ownerId,
    unitType,
    position: { ...position },
    hp: UNIT_DEFINITIONS[unitType].hp,
    formation: "line",
    cohesion: COMPLETE,
    supplied: true,
    order: { kind: "idle" },
    queuedOrders: [],
    movementProgress: 0,
    attackCooldown: 0,
    gatherProgress: 0,
  };
}

function dimensions(state: SimulationState): { width: number; height: number } {
  return { width: state.config.mapWidth, height: state.config.mapHeight };
}

function commandOrder(a: Command, b: Command): number {
  return a.executeTick - b.executeTick || a.playerId - b.playerId || a.sequence - b.sequence;
}

function sortedUnique(ids: number[]): number[] {
  return [...new Set(ids.map((id) => Math.trunc(id)).filter((id) => id > 0))].sort((a, b) => a - b);
}

function hasResources(current: ResourceStockpile, cost: ResourceStockpile): boolean {
  return (
    current.provisions >= cost.provisions &&
    current.timber >= cost.timber &&
    current.ore >= cost.ore &&
    current.insight >= cost.insight
  );
}

function spend(current: ResourceStockpile, cost: ResourceStockpile): void {
  current.provisions -= cost.provisions;
  current.timber -= cost.timber;
  current.ore -= cost.ore;
  current.insight -= cost.insight;
}

function addStockpile(target: ResourceStockpile, addition: ResourceStockpile): void {
  target.provisions = Math.min(MAX_RESOURCE, target.provisions + addition.provisions);
  target.timber = Math.min(MAX_RESOURCE, target.timber + addition.timber);
  target.ore = Math.min(MAX_RESOURCE, target.ore + addition.ore);
  target.insight = Math.min(MAX_RESOURCE, target.insight + addition.insight);
}

function scaleStockpile(stockpile: ResourceStockpile, percent: number): ResourceStockpile {
  return {
    provisions: Math.trunc((stockpile.provisions * percent) / 100),
    timber: Math.trunc((stockpile.timber * percent) / 100),
    ore: Math.trunc((stockpile.ore * percent) / 100),
    insight: Math.trunc((stockpile.insight * percent) / 100),
  };
}

function orderedNeighbors(position: Vec2): Vec2[] {
  // Cardinal-first ordering is a permanent deterministic navigation tie-break.
  return [
    { x: position.x, y: position.y - 1 },
    { x: position.x + 1, y: position.y },
    { x: position.x, y: position.y + 1 },
    { x: position.x - 1, y: position.y },
    { x: position.x + 1, y: position.y - 1 },
    { x: position.x + 1, y: position.y + 1 },
    { x: position.x - 1, y: position.y + 1 },
    { x: position.x - 1, y: position.y - 1 },
  ];
}

function clampInteger(value: number, min: number, max: number): number {
  const integer = Number.isFinite(value) ? Math.trunc(value) : min;
  return Math.max(min, Math.min(max, integer));
}

function titleResource(kind: ResourceKind): string {
  return kind.charAt(0).toUpperCase() + kind.slice(1);
}

function publicLawSlotId(family: LawFamily): string {
  return `law-slot-${family}`;
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isStructurallyValidCommand(value: unknown): value is Command {
  if (!isPlainRecord(value)) return false;
  if (
    !hasOwn(value, "version") ||
    value.version !== PROTOCOL_VERSION ||
    !hasOwn(value, "playerId") ||
    !validPositiveInteger(value.playerId) ||
    !hasOwn(value, "executeTick") ||
    !validNonNegativeInteger(value.executeTick) ||
    !hasOwn(value, "sequence") ||
    !validPositiveInteger(value.sequence) ||
    !hasOwn(value, "kind") ||
    typeof value.kind !== "string"
  ) {
    return false;
  }
  const validQueueFlag = !hasOwn(value, "queue") || typeof value.queue === "boolean";
  switch (value.kind) {
    case "move":
      return validIds(value.entityIds) && validPosition(value.target) && validQueueFlag;
    case "attack":
      return validIds(value.entityIds) && validPositiveInteger(value.targetId) && validQueueFlag;
    case "gather":
      return validIds(value.entityIds) && validPositiveInteger(value.nodeId) && validQueueFlag;
    case "build":
      return (
        validIds(value.workerIds) &&
        validPosition(value.position) &&
        isOwnDefinitionKey(BUILDING_DEFINITIONS, value.buildingType)
      );
    case "train":
      return (
        validPositiveInteger(value.buildingId) &&
        isOwnDefinitionKey(UNIT_DEFINITIONS, value.unitType) &&
        (!hasOwn(value, "count") || (validPositiveInteger(value.count) && value.count <= 5))
      );
    case "advanceEpoch":
      return validPositiveInteger(value.buildingId);
    case "setRally":
      return validPositiveInteger(value.buildingId) && validPosition(value.position);
    case "cancelQueue":
      return (
        validPositiveInteger(value.buildingId) &&
        (!hasOwn(value, "queueIndex") ||
          (validNonNegativeInteger(value.queueIndex) && value.queueIndex <= 7))
      );
    case "setFormation":
      return (
        validIds(value.entityIds) &&
        (value.formation === "line" ||
          value.formation === "loose" ||
          value.formation === "wedge" ||
          value.formation === "hold")
      );
    default:
      return false;
  }
}

function validIds(ids: unknown): ids is number[] {
  return (
    Array.isArray(ids) &&
    ids.length > 0 &&
    ids.length <= 500 &&
    ids.every((id) => validPositiveInteger(id))
  );
}

function validPosition(position: unknown): position is Vec2 {
  return (
    isPlainRecord(position) &&
    hasOwn(position, "x") &&
    hasOwn(position, "y") &&
    validBoundedInteger(position.x) &&
    validBoundedInteger(position.y)
  );
}

function validPositiveInteger(value: unknown): value is number {
  return validBoundedInteger(value) && value > 0;
}

function validNonNegativeInteger(value: unknown): value is number {
  return validBoundedInteger(value) && value >= 0;
}

function validBoundedInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isSafeInteger(value) &&
    Math.abs(value) <= 2_147_483_647
  );
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function isOwnDefinitionKey<T extends object>(definitions: T, value: unknown): value is keyof T {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(definitions, value);
}

function validateRestoredState(state: SimulationState): void {
  if (
    state === null ||
    typeof state !== "object" ||
    !Number.isInteger(state.tick) ||
    !Array.isArray(state.tiles) ||
    !Array.isArray(state.nodes) ||
    !Array.isArray(state.entities) ||
    !Array.isArray(state.players) ||
    !Array.isArray(state.pendingCommands) ||
    state.config === undefined ||
    state.originalConfig === undefined
  )
    throw new Error("Malformed Axiarch save state");
}

function assertIntegerTree(value: unknown, path = "state"): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || !Number.isInteger(value))
      throw new Error(`Invariant: non-integer at ${path}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertIntegerTree(item, `${path}[${index}]`));
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (child !== undefined) assertIntegerTree(child, `${path}.${key}`);
    }
  }
}
