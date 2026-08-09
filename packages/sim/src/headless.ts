import type {
  AIDoctrine,
  GameConfig,
  HeadlessMatchResult,
  PlayerId,
  ReplayFile,
} from "@axiarch/protocol";
import { GameSimulation } from "./simulation.js";

export interface HeadlessOptions {
  seed?: number;
  maxTicks?: number;
  invariantInterval?: number;
  doctrines?: Partial<Record<PlayerId, AIDoctrine>>;
  /** Defaults true so a supplied human setup still participates in bot audits. */
  autoplayHumans?: boolean;
}

export interface ReplayVerification {
  simulation: GameSimulation;
  matched: boolean;
  expectedHash: string;
  actualHash: string;
}

/** Runs a complete accelerated match with no browser, renderer, or elapsed time. */
export function runHeadlessMatch(
  suppliedConfig: GameConfig = { seed: 1 },
  options: HeadlessOptions = {},
): HeadlessMatchResult {
  const seed = options.seed ?? suppliedConfig.seed;
  const defaultPlayers = [
    {
      id: 1,
      name: "Northstar",
      controller: "ai" as const,
      doctrine: options.doctrines?.[1] ?? ("adaptive" as const),
    },
    {
      id: 2,
      name: "Emberwake",
      controller: "ai" as const,
      doctrine: options.doctrines?.[2] ?? ("adaptive" as const),
    },
  ];
  const players = (suppliedConfig.players ?? defaultPlayers).map((player) => ({
    ...player,
    controller: options.autoplayHumans === false ? player.controller : ("ai" as const),
    doctrine: options.doctrines?.[player.id] ?? player.doctrine ?? "adaptive",
  }));
  const config: GameConfig = {
    ...suppliedConfig,
    seed,
    players,
    ...(options.maxTicks === undefined ? {} : { maxTicks: options.maxTicks }),
  };
  const simulation = new GameSimulation(config);
  const interval = Math.max(1, Math.trunc(options.invariantInterval ?? 100));
  let invariantChecks = 1;
  while (!simulation.ended) {
    simulation.advance(interval);
    simulation.assertInvariants();
    invariantChecks += 1;
  }
  const snapshot = simulation.getSnapshot(undefined, true);
  const route = snapshot.victory.route ?? "draw";
  const nodes = snapshot.resourceNodes.reduce(
    (total, node) => ({
      remaining: total.remaining + node.remaining,
      maximum: total.maximum + node.maximum,
    }),
    { remaining: 0, maximum: 0 },
  );
  return {
    seed: snapshot.seed,
    ticks: snapshot.tick,
    seconds: Math.trunc(snapshot.tick / snapshot.ticksPerSecond),
    ...(snapshot.victory.winnerId === undefined ? {} : { winnerId: snapshot.victory.winnerId }),
    route,
    finalHash: snapshot.stateHash,
    invariantChecks,
    commands: simulation.getCommandCount(),
    players: snapshot.players.map((player) => ({
      playerId: player.id,
      score: player.score,
      epoch: player.epoch,
      population: player.population,
      eliminated: player.eliminated,
      resources: { ...player.resources },
      ...(player.doctrine === undefined ? {} : { doctrine: player.doctrine }),
    })),
    selectedLaws: snapshot.laws.map((law) => ({ id: law.id, family: law.family })),
    doctrines: snapshot.players
      .filter((player) => player.controller === "ai" && player.doctrine !== undefined)
      .map((player) => ({ playerId: player.id, doctrine: player.doctrine ?? "adaptive" })),
    terminalReason: snapshot.victory.message ?? "Match ended without a terminal message.",
    map: { width: snapshot.width, height: snapshot.height },
    resourceNodes: nodes,
  };
}

/** Re-simulates input commands and identifies deterministic drift at the final tick. */
export function replayMatch(replay: ReplayFile): ReplayVerification {
  const simulation = new GameSimulation(replay.config);
  for (const command of [...replay.commands].sort(
    (a, b) => a.executeTick - b.executeTick || a.playerId - b.playerId || a.sequence - b.sequence,
  )) {
    const result = simulation.enqueueCommand(command);
    if (!result.accepted) throw new Error(`Replay command rejected: ${result.reason ?? "unknown"}`);
  }
  while (simulation.tick < replay.finalTick && !simulation.ended) {
    simulation.advance(Math.min(100, replay.finalTick - simulation.tick));
  }
  const actualHash = simulation.getStateHash();
  return {
    simulation,
    matched: simulation.tick === replay.finalTick && actualHash === replay.finalHash,
    expectedHash: replay.finalHash,
    actualHash,
  };
}
