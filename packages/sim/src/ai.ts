import type {
  BuildingSnapshot,
  BuildingType,
  AIDoctrine,
  CommandIntent,
  EntitySnapshot,
  GameSnapshot,
  PlayerId,
  ResourceKind,
  UnitSnapshot,
  UnitType,
  Vec2,
} from "@axiarch/protocol";
import { BUILDING_DEFINITIONS, EPOCH_COSTS, UNIT_DEFINITIONS } from "./content.js";
import { chebyshevDistance } from "./map.js";
import type { AIState, RememberedEnemy } from "./state.js";

/**
 * Deterministic, fog-bound commander. Its only world input is a player-filtered
 * snapshot; remembered sightings are stored explicitly in the save state.
 */
export function planAI(
  snapshot: GameSnapshot,
  playerId: PlayerId,
  memory: AIState,
): CommandIntent[] {
  const player = snapshot.players.find((candidate) => candidate.id === playerId);
  if (player === undefined || player.eliminated || snapshot.victory.ended) return [];

  const own = snapshot.entities.filter((entity) => entity.ownerId === playerId);
  const enemies = snapshot.entities.filter(
    (entity) => entity.ownerId !== playerId && entity.visible,
  );
  updateMemory(memory, enemies, snapshot.tick);

  const ownUnits = own.filter(isUnit);
  const ownBuildings = own.filter(isBuilding);
  const workers = ownUnits.filter((unit) => unit.unitType === "worker");
  const military = ownUnits.filter((unit) => unit.unitType !== "worker");
  const citadel = ownBuildings.find((building) => building.buildingType === "citadel");
  if (citadel === undefined) return lastStandOrders(military, enemies);

  const intents: CommandIntent[] = [];
  const tacticalIntents: CommandIntent[] = [];
  memory.phase = choosePhase(snapshot.tick, player.epoch, military.length);

  assignIdleWorkers(snapshot, workers, player.resources, intents);
  managePopulation(snapshot, playerId, workers, ownBuildings, citadel, intents);
  manageInfrastructure(
    snapshot,
    playerId,
    workers,
    ownBuildings,
    citadel,
    player.epoch,
    memory.doctrine,
    intents,
  );
  manageAdvancement(player.resources, player.epoch, citadel, intents);
  manageProduction(
    snapshot,
    playerId,
    ownBuildings,
    ownUnits,
    enemies,
    player.epoch,
    memory.doctrine,
    intents,
  );
  manageScouting(snapshot, military, memory, tacticalIntents);
  manageArmy(snapshot, military, enemies, citadel, memory, tacticalIntents);

  // Tactical decisions are never starved by a large batch of worker
  // reassignments or production queues.
  return [...tacticalIntents, ...intents].slice(0, 24);
}

function updateMemory(memory: AIState, enemies: EntitySnapshot[], tick: number): void {
  const byId = new Map(memory.rememberedEnemies.map((enemy) => [enemy.id, enemy]));
  for (const enemy of enemies) {
    const strength =
      enemy.category === "unit"
        ? Math.max(1, Math.trunc(enemy.hp / 20))
        : Math.max(3, Math.trunc(enemy.hp / 100));
    byId.set(enemy.id, {
      id: enemy.id,
      category: enemy.category,
      ...(enemy.category === "building"
        ? { buildingType: enemy.buildingType }
        : { unitType: enemy.unitType }),
      position: { ...enemy.position },
      tick,
      strength,
    });
  }
  memory.rememberedEnemies = [...byId.values()]
    .filter((enemy) => enemy.category === "building" || tick - enemy.tick <= 1_800)
    .sort(
      (a, b) =>
        (a.buildingType === "citadel" ? -1 : 0) - (b.buildingType === "citadel" ? -1 : 0) ||
        b.tick - a.tick ||
        a.id - b.id,
    )
    .slice(0, 64)
    .sort((a, b) => a.id - b.id);
}

function choosePhase(tick: number, epoch: number, army: number): AIState["phase"] {
  if (epoch >= 4 || army >= 22) return "endgame";
  if (epoch >= 3 || army >= 12) return "pressure";
  if (tick >= 2_400 || epoch >= 2) return "develop";
  return "opening";
}

function assignIdleWorkers(
  snapshot: GameSnapshot,
  workers: UnitSnapshot[],
  resources: Record<ResourceKind, number>,
  intents: CommandIntent[],
): void {
  const idle = workers.filter((worker) => worker.order.kind === "idle");
  if (idle.length === 0) return;

  const priorities: ResourceKind[] = weightedResourcePriorities(resources);
  for (let index = 0; index < idle.length; index += 1) {
    const worker = idle[index];
    if (worker === undefined) continue;
    const kind = priorities[index % priorities.length];
    if (kind === undefined) continue;
    const candidates = snapshot.resourceNodes
      .filter((node) => node.kind === kind && node.remaining > 0)
      .sort(
        (a, b) =>
          chebyshevDistance(worker.position, a.position) -
            chebyshevDistance(worker.position, b.position) || a.id - b.id,
      );
    const node =
      candidates[0] ??
      snapshot.resourceNodes
        .filter((candidate) => candidate.remaining > 0)
        .sort((a, b) => a.id - b.id)[0];
    if (node !== undefined)
      intents.push({ kind: "gather", entityIds: [worker.id], nodeId: node.id });
  }
}

function weightedResourcePriorities(resources: Record<ResourceKind, number>): ResourceKind[] {
  const rank: Readonly<Record<ResourceKind, number>> = {
    provisions: 0,
    timber: 1,
    ore: 2,
    insight: 3,
  };
  const values: Array<[ResourceKind, number]> = [
    ["provisions", Math.trunc(resources.provisions / 5)],
    ["timber", Math.trunc(resources.timber / 4)],
    ["ore", Math.trunc(resources.ore / 3)],
    ["insight", Math.trunc(resources.insight / 2)],
  ];
  return values.sort((a, b) => a[1] - b[1] || rank[a[0]] - rank[b[0]]).map(([kind]) => kind);
}

function managePopulation(
  snapshot: GameSnapshot,
  playerId: PlayerId,
  workers: UnitSnapshot[],
  buildings: BuildingSnapshot[],
  citadel: BuildingSnapshot,
  intents: CommandIntent[],
): void {
  const player = snapshot.players.find((candidate) => candidate.id === playerId);
  if (player === undefined || workers.length === 0) return;
  const pendingDwelling = buildings.some(
    (building) => building.buildingType === "dwelling" && building.construction < 1000,
  );
  if (player.populationCap - player.population > 3 || pendingDwelling) return;
  const position = findBuildPosition(snapshot, citadel.position, buildings.length + 1);
  if (position !== undefined) {
    intents.push({
      kind: "build",
      workerIds: [workers[0]?.id ?? 0],
      buildingType: "dwelling",
      position,
    });
  }
}

function manageInfrastructure(
  snapshot: GameSnapshot,
  _playerId: PlayerId,
  workers: UnitSnapshot[],
  buildings: BuildingSnapshot[],
  citadel: BuildingSnapshot,
  epoch: number,
  doctrine: AIDoctrine,
  intents: CommandIntent[],
): void {
  if (workers.length === 0) return;
  const unfinished = buildings
    .filter((building) => building.construction < 1000)
    .sort((a, b) => a.id - b.id)[0];
  if (unfinished !== undefined) {
    intents.push({
      kind: "build",
      workerIds: [workers[0]?.id ?? 0],
      buildingType: unfinished.buildingType,
      position: { ...unfinished.position },
    });
    return;
  }
  const desired: BuildingType[] =
    doctrine === "fortress"
      ? ["barracks", "watchtower", "range", "storehouse", "watchtower"]
      : doctrine === "expansionist"
        ? ["storehouse", "barracks", "range", "storehouse", "watchtower"]
        : ["barracks", "range", "storehouse", "watchtower"];
  if (epoch >= 2) {
    if (doctrine === "investigator") desired.push("atlas", "stable");
    else desired.push("stable", "atlas");
  }
  if (epoch >= 3) desired.push("workshop", "barracks");
  if (epoch >= 4) desired.push("beacon");

  for (let index = 0; index < desired.length; index += 1) {
    const type = desired[index];
    if (type === undefined) continue;
    const wantedCount =
      (type === "barracks" && epoch >= 3) ||
      (type === "watchtower" && doctrine === "fortress") ||
      (type === "storehouse" && doctrine === "expansionist")
        ? 2
        : 1;
    if (buildings.filter((building) => building.buildingType === type).length >= wantedCount)
      continue;
    const position =
      type === "storehouse" && epoch >= 2
        ? findExpansionPosition(snapshot, citadel.position)
        : findBuildPosition(snapshot, citadel.position, index + buildings.length);
    if (position !== undefined) {
      intents.push({
        kind: "build",
        workerIds: [workers[0]?.id ?? 0],
        buildingType: type,
        position,
      });
    }
    return;
  }
}

function manageAdvancement(
  resources: Record<ResourceKind, number>,
  epoch: 1 | 2 | 3 | 4,
  citadel: BuildingSnapshot,
  intents: CommandIntent[],
): void {
  if (epoch >= 4 || citadel.queue.some((item) => item.kind === "epoch")) return;
  const target = (epoch + 1) as 2 | 3 | 4;
  const cost = EPOCH_COSTS[target];
  if (
    resources.provisions >= cost.provisions &&
    resources.timber >= cost.timber &&
    resources.ore >= cost.ore &&
    resources.insight >= cost.insight
  ) {
    intents.push({ kind: "advanceEpoch", buildingId: citadel.id });
  }
}

function manageProduction(
  snapshot: GameSnapshot,
  playerId: PlayerId,
  buildings: BuildingSnapshot[],
  units: UnitSnapshot[],
  enemies: EntitySnapshot[],
  epoch: number,
  doctrine: AIDoctrine,
  intents: CommandIntent[],
): void {
  const player = snapshot.players.find((candidate) => candidate.id === playerId);
  if (player === undefined || player.population >= player.populationCap) return;
  const committingToHorizon =
    snapshot.victoryRoutes.includes("horizon") && epoch === 3 && snapshot.tick >= 7_200;
  const workerCount = units.filter((unit) => unit.unitType === "worker").length;
  const desiredWorkers =
    9 +
    epoch * 3 +
    (doctrine === "expansionist"
      ? 4
      : doctrine === "investigator"
        ? 2
        : doctrine === "raider"
          ? -2
          : 0);
  const citadel = buildings.find(
    (building) => building.buildingType === "citadel" && building.construction >= 1000,
  );
  if (
    !committingToHorizon &&
    workerCount < desiredWorkers &&
    citadel !== undefined &&
    citadel.queue.length < 2
  ) {
    intents.push({ kind: "train", buildingId: citadel.id, unitType: "worker" });
  }

  const militaryCount = units.length - workerCount;
  const advancing = buildings.some((building) =>
    building.queue.some((item) => item.kind === "epoch"),
  );
  // Once a mature army exists, protect the next-epoch provision reserve instead
  // of mindlessly converting every incoming ration into another soldier.
  if (
    advancing ||
    committingToHorizon ||
    (epoch === 3 &&
      militaryCount >= 10 &&
      player.resources.provisions < EPOCH_COSTS[4].provisions) ||
    (epoch === 2 && militaryCount >= 8 && player.resources.provisions < EPOCH_COSTS[3].provisions)
  )
    return;

  const enemyRoles = enemies.filter(isUnit).reduce<Record<string, number>>((counts, enemy) => {
    counts[enemy.unitType] = (counts[enemy.unitType] ?? 0) + 1;
    return counts;
  }, {});
  const preferred: UnitType[] =
    doctrine === "raider"
      ? ["rider", "scout", "skirmisher", "line", "siege", "guard"]
      : doctrine === "fortress"
        ? ["guard", "skirmisher", "siege", "line", "rider", "scout"]
        : (enemyRoles.rider ?? 0) > (enemyRoles.skirmisher ?? 0)
          ? ["guard", "skirmisher", "line", "rider", "siege", "scout"]
          : ["line", "rider", "skirmisher", "guard", "siege", "scout"];
  const scouts =
    units.filter((unit) => unit.unitType === "scout").length +
    buildings.flatMap((building) => building.queue).filter((item) => item.unitType === "scout")
      .length;

  for (const building of buildings.sort((a, b) => a.id - b.id)) {
    if (building.construction < 1000 || building.queue.length >= 2) continue;
    const unitType =
      scouts < 2 && UNIT_DEFINITIONS.scout.producer.includes(building.buildingType)
        ? "scout"
        : preferred.find((candidate) => {
            const definition = UNIT_DEFINITIONS[candidate];
            return (
              definition.epoch <= epoch &&
              definition.producer.includes(building.buildingType) &&
              (candidate !== "scout" || scouts < 2)
            );
          });
    if (unitType !== undefined) intents.push({ kind: "train", buildingId: building.id, unitType });
  }
}

function manageScouting(
  snapshot: GameSnapshot,
  military: UnitSnapshot[],
  memory: AIState,
  intents: CommandIntent[],
): void {
  const scout = military.find((unit) => unit.unitType === "scout");
  if (scout === undefined || scout.order.kind !== "idle") return;
  if (chebyshevDistance(scout.position, memory.scoutTarget) <= 2) {
    const waypoints: Vec2[] = [
      { x: 4, y: 4 },
      { x: snapshot.width - 5, y: 4 },
      { x: snapshot.width - 5, y: snapshot.height - 5 },
      { x: 4, y: snapshot.height - 5 },
      { x: Math.trunc(snapshot.width / 2), y: Math.trunc(snapshot.height / 2) },
    ];
    const current = waypoints.findIndex(
      (waypoint) => waypoint.x === memory.scoutTarget.x && waypoint.y === memory.scoutTarget.y,
    );
    memory.scoutTarget = {
      ...(waypoints[(current + 1 + waypoints.length) % waypoints.length] ??
        waypoints[0] ?? { x: 4, y: 4 }),
    };
  }
  intents.push({ kind: "move", entityIds: [scout.id], target: { ...memory.scoutTarget } });
}

function manageArmy(
  snapshot: GameSnapshot,
  military: UnitSnapshot[],
  visibleEnemies: EntitySnapshot[],
  citadel: BuildingSnapshot,
  memory: AIState,
  intents: CommandIntent[],
): void {
  const fieldArmy = military.filter((unit) => unit.unitType !== "scout");
  if (fieldArmy.length === 0) return;
  const conquestOnly =
    snapshot.victoryRoutes.length === 1 && snapshot.victoryRoutes[0] === "conquest";
  const desiredFormation =
    memory.doctrine === "raider"
      ? "wedge"
      : memory.doctrine === "fortress"
        ? "hold"
        : memory.doctrine === "investigator"
          ? "loose"
          : "line";
  const reform = fieldArmy.filter((unit) => unit.formation !== desiredFormation);
  if (reform.length > 0) {
    intents.push({
      kind: "setFormation",
      entityIds: reform.map((unit) => unit.id),
      formation: desiredFormation,
    });
  }
  const nearbyEnemies = visibleEnemies.filter(
    (enemy) => chebyshevDistance(enemy.position, citadel.position) <= 11,
  );
  if (nearbyEnemies.length > 0) {
    const target = nearbyEnemies.sort((a, b) => a.hp - b.hp || a.id - b.id)[0];
    if (target !== undefined)
      intents.push({
        kind: "attack",
        entityIds: fieldArmy.map((unit) => unit.id),
        targetId: target.id,
      });
    return;
  }

  const ownStrength = fieldArmy.reduce(
    (sum, unit) => sum + Math.max(1, Math.trunc(unit.hp / 20)),
    0,
  );
  const enemyStrength = visibleEnemies.reduce(
    (sum, enemy) => sum + Math.max(1, Math.trunc(enemy.hp / 20)),
    0,
  );
  if (enemyStrength > ownStrength * 2 && !(conquestOnly && memory.attackTarget !== undefined)) {
    intents.push({
      kind: "move",
      entityIds: fieldArmy.map((unit) => unit.id),
      target: { ...citadel.position },
    });
    return;
  }

  const visibleTarget = [...visibleEnemies].sort((a, b) => {
    const priority = (entity: EntitySnapshot): number => {
      if (entity.category === "building" && entity.buildingType === "citadel") return 0;
      if (
        memory.doctrine === "raider" &&
        entity.category === "unit" &&
        entity.unitType === "worker"
      )
        return 1;
      if (entity.category === "unit") return 2;
      return 3;
    };
    return priority(a) - priority(b) || a.hp - b.hp || a.id - b.id;
  })[0];
  const visibleCitadel = visibleEnemies.find(
    (enemy) => enemy.category === "building" && enemy.buildingType === "citadel",
  );
  const rememberedStructures = [...memory.rememberedEnemies]
    .filter((enemy) => enemy.category === "building")
    .sort(
      (a, b) =>
        (a.buildingType === "citadel" ? -1 : 0) - (b.buildingType === "citadel" ? -1 : 0) ||
        b.tick - a.tick ||
        a.id - b.id,
    );
  const rememberedCitadel = rememberedStructures.find((enemy) => enemy.buildingType === "citadel");
  const rememberedStructure = rememberedCitadel ?? rememberedStructures[0];
  const assaultThreshold = conquestOnly
    ? memory.doctrine === "raider"
      ? 14
      : memory.doctrine === "fortress"
        ? 22
        : 18
    : memory.doctrine === "raider"
      ? 5
      : memory.doctrine === "fortress"
        ? 13
        : 7;
  const rememberedThreshold = conquestOnly
    ? memory.attackTarget === undefined
      ? assaultThreshold
      : 4
    : memory.doctrine === "raider"
      ? 6
      : memory.doctrine === "fortress"
        ? 15
        : 9;
  const forceHasReachedCitadel =
    visibleCitadel !== undefined &&
    fieldArmy.some((unit) => chebyshevDistance(unit.position, visibleCitadel.position) <= 8);
  if (
    visibleCitadel !== undefined &&
    (fieldArmy.length >= assaultThreshold || forceHasReachedCitadel)
  ) {
    intents.push({
      kind: "attack",
      entityIds: fieldArmy.map((unit) => unit.id),
      targetId: visibleCitadel.id,
    });
  } else if (
    fieldArmy.length >= rememberedThreshold &&
    rememberedCitadel !== undefined &&
    (conquestOnly || memory.doctrine === "raider")
  ) {
    memory.attackTarget = { ...rememberedCitadel.position };
    intents.push({
      kind: "move",
      entityIds: fieldArmy.map((unit) => unit.id),
      target: { ...rememberedCitadel.position },
    });
  } else if (fieldArmy.length >= assaultThreshold && visibleTarget !== undefined) {
    intents.push({
      kind: "attack",
      entityIds: fieldArmy.map((unit) => unit.id),
      targetId: visibleTarget.id,
    });
  } else if (fieldArmy.length >= rememberedThreshold && rememberedStructure !== undefined) {
    memory.attackTarget = { ...rememberedStructure.position };
    intents.push({
      kind: "move",
      entityIds: fieldArmy.map((unit) => unit.id),
      target: { ...rememberedStructure.position },
    });
  } else if (fieldArmy.length >= 5 && !conquestOnly) {
    // Project power across all nexuses instead of balling indefinitely at the
    // middle. This also creates the multi-front fights Convergence is for.
    const objectives =
      snapshot.objectives.length > 0
        ? snapshot.objectives.map((objective) => objective.position)
        : [{ x: Math.trunc(snapshot.width / 2), y: Math.trunc(snapshot.height / 2) }];
    const groups = objectives.map(() => [] as UnitSnapshot[]);
    fieldArmy.forEach((unit, index) => groups[index % groups.length]?.push(unit));
    groups.forEach((group, index) => {
      const target = objectives[index];
      if (target === undefined || group.length === 0) return;
      const needsOrder = group.filter(
        (unit) =>
          unit.order.kind === "idle" ||
          (unit.order.kind === "move" && chebyshevDistance(unit.order.target, target) > 1),
      );
      if (needsOrder.length > 0) {
        intents.push({
          kind: "move",
          entityIds: needsOrder.map((unit) => unit.id),
          target: { ...target },
        });
      }
    });
  }
}

function lastStandOrders(military: UnitSnapshot[], enemies: EntitySnapshot[]): CommandIntent[] {
  const target = enemies.sort((a, b) => a.hp - b.hp || a.id - b.id)[0];
  if (target === undefined || military.length === 0) return [];
  return [{ kind: "attack", entityIds: military.map((unit) => unit.id), targetId: target.id }];
}

function findBuildPosition(snapshot: GameSnapshot, origin: Vec2, salt: number): Vec2 | undefined {
  const offsets: Vec2[] = [
    { x: 3, y: 0 },
    { x: 3, y: 2 },
    { x: 0, y: 3 },
    { x: -3, y: 2 },
    { x: -3, y: 0 },
    { x: -3, y: -2 },
    { x: 0, y: -3 },
    { x: 3, y: -2 },
    { x: 5, y: 0 },
    { x: 0, y: 5 },
    { x: -5, y: 0 },
    { x: 0, y: -5 },
  ];
  for (const radius of [7, 9, 11]) {
    for (let offset = -radius; offset <= radius; offset += 2) {
      offsets.push(
        { x: radius, y: offset },
        { x: -radius, y: -offset },
        { x: offset, y: radius },
        { x: -offset, y: -radius },
      );
    }
  }
  for (let index = 0; index < offsets.length; index += 1) {
    const offset = offsets[(index + salt) % offsets.length];
    if (offset === undefined) continue;
    const candidate = { x: origin.x + offset.x, y: origin.y + offset.y };
    if (isBuildable(snapshot, candidate)) return candidate;
  }
  return undefined;
}

function findExpansionPosition(snapshot: GameSnapshot, origin: Vec2): Vec2 | undefined {
  const center = { x: Math.trunc(snapshot.width / 2), y: Math.trunc(snapshot.height / 2) };
  for (let step = 8; step >= 3; step -= 1) {
    const candidate = {
      x: origin.x + Math.sign(center.x - origin.x) * step,
      y: origin.y + Math.sign(center.y - origin.y) * Math.trunc(step / 2),
    };
    if (isBuildable(snapshot, candidate)) return candidate;
  }
  return findBuildPosition(snapshot, origin, 9);
}

function isBuildable(snapshot: GameSnapshot, position: Vec2): boolean {
  if (
    position.x < 1 ||
    position.y < 1 ||
    position.x >= snapshot.width - 1 ||
    position.y >= snapshot.height - 1
  )
    return false;
  const tile = snapshot.terrain[position.y * snapshot.width + position.x];
  if (tile === undefined || !tile.explored || !tile.passable) return false;
  return !snapshot.entities.some((entity) => chebyshevDistance(entity.position, position) <= 1);
}

function isUnit(entity: EntitySnapshot): entity is UnitSnapshot {
  return entity.category === "unit";
}

function isBuilding(entity: EntitySnapshot): entity is BuildingSnapshot {
  return entity.category === "building";
}

export function createInitialAIState(
  spawn: Vec2,
  width: number,
  height: number,
  doctrine: AIDoctrine = "adaptive",
): AIState {
  const targetX = spawn.x < width / 2 ? width - 5 : 4;
  return {
    nextThinkTick: 10,
    sequence: 0,
    phase: "opening",
    doctrine,
    rememberedEnemies: [] as RememberedEnemy[],
    scoutTarget: { x: targetX, y: Math.trunc(height / 2) },
  };
}

export function canAffordDefinition(
  resources: Record<ResourceKind, number>,
  type: UnitType | BuildingType,
): boolean {
  const cost =
    type in UNIT_DEFINITIONS
      ? UNIT_DEFINITIONS[type as UnitType].cost
      : BUILDING_DEFINITIONS[type as BuildingType].cost;
  return (
    resources.provisions >= cost.provisions &&
    resources.timber >= cost.timber &&
    resources.ore >= cost.ore &&
    resources.insight >= cost.insight
  );
}
