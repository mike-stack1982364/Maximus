#!/usr/bin/env node

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import {
  CAUSAL_LAWS,
  GameSimulation,
  TERRAIN_DEFINITIONS,
  TICKS_PER_SECOND,
  generateFairWorld,
  inBounds,
  replayMatch,
  runHeadlessMatch,
  tileIndex,
  normalizeSeed,
  type AIDoctrine,
  type GameConfig,
  type GeneratedWorld,
  type HeadlessMatchResult,
  type ResourceKind,
  type ResourceStockpile,
  type Vec2,
} from "@axiarch/sim";

const DOCTRINES: readonly AIDoctrine[] = [
  "adaptive",
  "raider",
  "fortress",
  "investigator",
  "expansionist",
];
const RESOURCE_KINDS: readonly ResourceKind[] = ["provisions", "timber", "ore", "insight"];
const LAW_FAMILIES = ["material", "weather", "ecology"] as const;
const SHIPPED_MAP_SIZES = [
  { width: 40, height: 30 },
  { width: 56, height: 42 },
  { width: 72, height: 54 },
] as const;

interface RunnerOptions {
  matches: number;
  seedOffset: number;
  maxTicks: number;
  invariantInterval: number;
  replaySample: number;
  assert: boolean;
  jsonPath?: string;
}

interface MapAudit {
  valid: boolean;
  failures: string[];
  connectedStarts: boolean;
  reachableKindsByStart: Record<string, ResourceKind[]>;
  localResourcesByStart: Record<string, ResourceStockpile>;
  worstLocalResourceRatio: number;
  nodeCount: number;
  totalNodeCapacity: number;
}

interface DeterminismAudit {
  checked: true;
  twinMatched: boolean;
  replayMatched: boolean;
  headlessMatchedInteractive: boolean;
  expectedHash: string;
  twinHash: string;
  replayHash: string;
  interactiveHash: string;
}

interface MatchRecord {
  index: number;
  seed: number;
  doctrines: { player1: AIDoctrine; player2: AIDoctrine };
  mapSize: { width: number; height: number };
  elapsedMilliseconds: number;
  violations: string[];
  mapAudit?: MapAudit;
  determinism?: DeterminismAudit;
  result?: HeadlessMatchResult;
  error?: string;
}

interface GateResult {
  id: string;
  passed: boolean;
  actual: string | number | boolean;
  expected: string;
}

interface TournamentSummary {
  requested: number;
  executed: number;
  cleanMatches: number;
  failedMatches: number;
  naturalCompletions: number;
  stalemates: number;
  completionRate: number;
  winsByPlayer: Record<string, number>;
  routes: Record<string, number>;
  mapSizes: Record<string, number>;
  doctrines: Record<string, number>;
  doctrinePairs: Record<string, number>;
  selectedLaws: Record<string, number>;
  ticks: {
    minimum: number;
    median: number;
    p95: number;
    maximum: number;
  };
  invariantChecks: number;
  commands: number;
  mapAuditFailures: number;
  sustainabilityFailures: number;
  determinismChecks: number;
  determinismFailures: number;
  nodeRemainingFraction: number;
  elapsedMilliseconds: number;
  gates: GateResult[];
  passed: boolean;
}

interface TournamentReport {
  schemaVersion: 1;
  generatedAt: string;
  runner: "axiarch-headless-tournament";
  options: RunnerOptions;
  coverageNotes: string[];
  summary: TournamentSummary;
  matches: MatchRecord[];
}

async function main(): Promise<void> {
  const options = parseArguments(process.argv.slice(2));
  if (options.matches < 1) throw new Error("--matches must be at least 1");
  const startedAt = performance.now();
  const replayIndices = sampleIndices(options.matches, options.replaySample);
  const records: MatchRecord[] = [];

  for (let index = 0; index < options.matches; index += 1) {
    const config = createMatchConfig(index, options);
    const player1 = config.players?.[0]?.doctrine ?? "adaptive";
    const player2 = config.players?.[1]?.doctrine ?? "adaptive";
    const record: MatchRecord = {
      index,
      seed: config.seed,
      doctrines: { player1, player2 },
      mapSize: {
        width: config.mapWidth ?? 48,
        height: config.mapHeight ?? 36,
      },
      elapsedMilliseconds: 0,
      violations: [],
    };
    const matchStartedAt = performance.now();
    try {
      record.mapAudit = auditMap(config);
      if (!record.mapAudit.valid) {
        record.violations.push(...record.mapAudit.failures.map((failure) => `map: ${failure}`));
      }

      const result = runHeadlessMatch(config, {
        maxTicks: options.maxTicks,
        invariantInterval: options.invariantInterval,
        doctrines: { 1: player1, 2: player2 },
      });
      record.result = result;
      record.violations.push(...auditResult(result, config, options));

      if (replayIndices.has(index)) {
        record.determinism = auditDeterminism(config, result, options);
        if (
          !record.determinism.twinMatched ||
          !record.determinism.replayMatched ||
          !record.determinism.headlessMatchedInteractive
        ) {
          record.violations.push("determinism: twin, replay, or host hash mismatch");
        }
      }
    } catch (error) {
      record.error = errorMessage(error);
      record.violations.push(`execution: ${record.error}`);
    } finally {
      record.elapsedMilliseconds = round(performance.now() - matchStartedAt, 3);
      records.push(record);
      if ((index + 1) % 10 === 0 || index + 1 === options.matches) {
        const completed = records.filter(
          (candidate) =>
            candidate.result?.winnerId !== undefined && candidate.result.route !== "draw",
        ).length;
        console.log(
          `Progress ${index + 1}/${options.matches}: ${completed} natural completions, ${records.filter((candidate) => candidate.violations.length > 0).length} flagged`,
        );
      }
    }
  }

  const elapsedMilliseconds = performance.now() - startedAt;
  const summary = summarize(records, options, elapsedMilliseconds);
  const report: TournamentReport = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    runner: "axiarch-headless-tournament",
    options,
    coverageNotes: [
      "Every result came from the public @axiarch/sim API; no result, winner, duration, law, doctrine, or resource value is synthesized.",
      "Automated completion and sustainability gates do not establish human fun, tutorial clarity, accessibility, or cognitive transfer; those retain separate playtest gates.",
      "Resource sustainability uses authoritative final stockpiles and resource-node capacity. It does not infer unexported gather/spend history.",
    ],
    summary,
    matches: records,
  };

  printSummary(report);
  if (options.jsonPath !== undefined) await writeReport(options.jsonPath, report);
  if (options.assert && !summary.passed) process.exitCode = 1;
}

function createMatchConfig(index: number, options: RunnerOptions): GameConfig {
  const doctrine1 = DOCTRINES[index % DOCTRINES.length] ?? "adaptive";
  const doctrine2 =
    DOCTRINES[Math.trunc(index / DOCTRINES.length) % DOCTRINES.length] ?? "adaptive";
  const size = SHIPPED_MAP_SIZES[index % SHIPPED_MAP_SIZES.length] ?? SHIPPED_MAP_SIZES[0];
  return {
    seed: options.seedOffset + index + 1,
    mapWidth: size.width,
    mapHeight: size.height,
    maxTicks: options.maxTicks,
    players: [
      {
        id: 1,
        name: `Northstar ${doctrine1}`,
        controller: "ai",
        team: 1,
        doctrine: doctrine1,
      },
      {
        id: 2,
        name: `Emberwake ${doctrine2}`,
        controller: "ai",
        team: 2,
        doctrine: doctrine2,
      },
    ],
    victoryRoutes: ["conquest", "convergence", "horizon"],
  };
}

function auditResult(
  result: HeadlessMatchResult,
  config: GameConfig,
  options: RunnerOptions,
): string[] {
  const failures: string[] = [];
  const expectedPlayers = new Set(config.players?.map((player) => player.id) ?? []);
  if (result.seed !== normalizeSeed(config.seed)) {
    failures.push(`seed mismatch: ${result.seed} != ${config.seed}`);
  }
  if (!Number.isInteger(result.ticks) || result.ticks <= 0) {
    failures.push(`invalid terminal tick ${result.ticks}`);
  }
  if (result.ticks > options.maxTicks) {
    failures.push(`tick cap exceeded: ${result.ticks} > ${options.maxTicks}`);
  }
  if (result.invariantChecks < 2) {
    failures.push("invariants were not checked during the match");
  }
  if (result.commands <= 0) failures.push("AI issued no commands");
  if (result.finalHash.length < 8) failures.push("terminal hash is missing");
  if (result.terminalReason.trim().length === 0) {
    failures.push("terminal reason is missing");
  }
  if (result.winnerId !== undefined && !expectedPlayers.has(result.winnerId)) {
    failures.push(`invalid winner ${result.winnerId}`);
  }
  if (result.players.length !== expectedPlayers.size) {
    failures.push(`player result count ${result.players.length} != ${expectedPlayers.size}`);
  }
  if (
    result.resourceNodes.maximum <= 0 ||
    result.resourceNodes.remaining < 0 ||
    result.resourceNodes.remaining > result.resourceNodes.maximum
  ) {
    failures.push("resource-node totals violate capacity bounds");
  }

  const finalStock = result.players.reduce(
    (sum, player) => sum + stockpileTotal(player.resources),
    0,
  );
  for (const player of result.players) {
    for (const kind of RESOURCE_KINDS) {
      const value = player.resources[kind];
      if (!Number.isInteger(value) || value < 0) {
        failures.push(`player ${player.playerId} has invalid ${kind}: ${value}`);
      }
    }
    if (!Number.isInteger(player.population) || player.population < 0) {
      failures.push(`player ${player.playerId} has invalid population`);
    }
  }
  if (result.resourceNodes.remaining + finalStock <= 0) {
    failures.push("map and player resource reserves are entirely exhausted");
  }

  if (result.selectedLaws.length !== LAW_FAMILIES.length) {
    failures.push(`expected ${LAW_FAMILIES.length} selected laws`);
  }
  for (const family of LAW_FAMILIES) {
    if (result.selectedLaws.filter((law) => law.family === family).length !== 1) {
      failures.push(`law family ${family} is absent or duplicated`);
    }
  }
  if (new Set(result.selectedLaws.map((law) => law.id)).size !== result.selectedLaws.length) {
    failures.push("selected law IDs are duplicated");
  }
  if (result.doctrines.length !== expectedPlayers.size) {
    failures.push("headless result omitted AI doctrine metadata");
  }
  const expectedWidth = config.mapWidth ?? 48;
  const expectedHeight = config.mapHeight ?? 36;
  if (result.map.width !== expectedWidth || result.map.height !== expectedHeight) {
    failures.push(
      `map dimensions ${result.map.width}x${result.map.height} != ${expectedWidth}x${expectedHeight}`,
    );
  }
  return failures;
}

function auditMap(config: GameConfig): MapAudit {
  const width = config.mapWidth ?? 48;
  const height = config.mapHeight ?? 36;
  const world = generateFairWorld(config.seed, width, height, config.players?.length ?? 2);
  const failures: string[] = [];
  const reachableByStart = world.spawns.map((spawn) => floodFill(spawn, world, width, height));
  const connectedStarts =
    world.spawns.length >= 2 &&
    world.spawns.slice(1).every((spawn) => reachableByStart[0]?.has(positionKey(spawn)));
  if (!connectedStarts) failures.push("starting regions are disconnected");

  if (new Set(world.nodes.map((node) => node.id)).size !== world.nodes.length) {
    failures.push("resource node IDs are not unique");
  }
  for (const node of world.nodes) {
    if (!inBounds(node.position, width, height)) {
      failures.push(`resource node ${node.id} is out of bounds`);
    }
    if (!Number.isInteger(node.remaining) || node.remaining < 0 || node.remaining > node.maximum) {
      failures.push(`resource node ${node.id} violates capacity bounds`);
    }
  }

  const reachableKindsByStart: Record<string, ResourceKind[]> = {};
  const localResourcesByStart: Record<string, ResourceStockpile> = {};
  world.spawns.forEach((spawn, startIndex) => {
    const reachable = reachableByStart[startIndex] ?? new Set<string>();
    const reachableKinds = RESOURCE_KINDS.filter((kind) =>
      world.nodes.some((node) => node.kind === kind && reachable.has(positionKey(node.position))),
    );
    reachableKindsByStart[String(startIndex + 1)] = [...reachableKinds];
    for (const kind of RESOURCE_KINDS) {
      if (!reachableKinds.includes(kind)) {
        failures.push(`start ${startIndex + 1} cannot reach ${kind}`);
      }
    }
    const local = emptyStockpile();
    for (const node of world.nodes) {
      if (chebyshev(spawn, node.position) <= 8) {
        local[node.kind] += node.maximum;
      }
    }
    localResourcesByStart[String(startIndex + 1)] = local;
  });

  let worstLocalResourceRatio = 1;
  for (const kind of RESOURCE_KINDS) {
    const values = Object.values(localResourcesByStart).map((stockpile) => stockpile[kind]);
    const minimum = Math.min(...values);
    const maximum = Math.max(...values);
    const ratio = minimum <= 0 ? Number.POSITIVE_INFINITY : maximum / minimum;
    worstLocalResourceRatio = Math.max(worstLocalResourceRatio, ratio);
    if (ratio > 1.25) {
      failures.push(`${kind} local capacity ratio ${round(ratio, 3)} exceeds 1.25`);
    }
  }

  const totalNodeCapacity = world.nodes.reduce((sum, node) => sum + node.maximum, 0);
  if (totalNodeCapacity <= 0) failures.push("map has no resource capacity");
  return {
    valid: failures.length === 0,
    failures,
    connectedStarts,
    reachableKindsByStart,
    localResourcesByStart,
    worstLocalResourceRatio: round(worstLocalResourceRatio, 5),
    nodeCount: world.nodes.length,
    totalNodeCapacity,
  };
}

function auditDeterminism(
  config: GameConfig,
  expected: HeadlessMatchResult,
  options: RunnerOptions,
): DeterminismAudit {
  const doctrines = Object.fromEntries(
    (config.players ?? []).map((player) => [player.id, player.doctrine ?? "adaptive"]),
  ) as Partial<Record<number, AIDoctrine>>;
  const twin = runHeadlessMatch(config, {
    maxTicks: options.maxTicks,
    invariantInterval: options.invariantInterval,
    doctrines,
  });
  const twinMatched =
    twin.finalHash === expected.finalHash &&
    twin.ticks === expected.ticks &&
    twin.winnerId === expected.winnerId &&
    twin.route === expected.route &&
    twin.commands === expected.commands &&
    twin.terminalReason === expected.terminalReason;

  const interactive = new GameSimulation(config);
  while (!interactive.ended) {
    interactive.step(options.invariantInterval);
    interactive.assertInvariants();
  }
  const interactiveHash = interactive.getStateHash();
  const replay = replayMatch(interactive.getReplay());
  return {
    checked: true,
    twinMatched,
    replayMatched: replay.matched,
    headlessMatchedInteractive:
      interactiveHash === expected.finalHash && interactive.tick === expected.ticks,
    expectedHash: expected.finalHash,
    twinHash: twin.finalHash,
    replayHash: replay.actualHash,
    interactiveHash,
  };
}

function summarize(
  records: MatchRecord[],
  options: RunnerOptions,
  elapsedMilliseconds: number,
): TournamentSummary {
  const successful = records.filter(
    (record): record is MatchRecord & { result: HeadlessMatchResult } =>
      record.result !== undefined,
  );
  const natural = successful.filter(
    ({ result }) => result.winnerId !== undefined && result.route !== "draw",
  );
  const stalemates = successful.length - natural.length;
  const winsByPlayer = countBy(natural.map(({ result }) => String(result.winnerId)));
  const routes = countBy(successful.map(({ result }) => result.route));
  const mapSizes = countBy(
    successful.map(({ result }) => `${result.map.width}x${result.map.height}`),
  );
  const doctrines = countBy(
    successful.flatMap(({ result }) => result.doctrines.map((entry) => entry.doctrine)),
  );
  const doctrinePairs = countBy(
    records.map((record) => `${record.doctrines.player1} vs ${record.doctrines.player2}`),
  );
  const selectedLaws = countBy(
    successful.flatMap(({ result }) => result.selectedLaws.map((law) => law.id)),
  );
  const ticks = successful.map(({ result }) => result.ticks).sort((a, b) => a - b);
  const invariantChecks = successful.reduce((sum, { result }) => sum + result.invariantChecks, 0);
  const commands = successful.reduce((sum, { result }) => sum + result.commands, 0);
  const mapAuditFailures = records.filter((record) => record.mapAudit?.valid === false).length;
  const sustainabilityFailures = successful.filter(({ result }) => {
    const stocks = result.players.reduce(
      (sum, player) => sum + stockpileTotal(player.resources),
      0,
    );
    return (
      result.resourceNodes.maximum <= 0 ||
      result.resourceNodes.remaining < 0 ||
      result.resourceNodes.remaining > result.resourceNodes.maximum ||
      result.resourceNodes.remaining + stocks <= 0
    );
  }).length;
  const deterministic = records.filter(
    (record): record is MatchRecord & { determinism: DeterminismAudit } =>
      record.determinism !== undefined,
  );
  const determinismFailures = deterministic.filter(
    ({ determinism }) =>
      !determinism.twinMatched ||
      !determinism.replayMatched ||
      !determinism.headlessMatchedInteractive,
  ).length;
  const totalRemaining = successful.reduce(
    (sum, { result }) => sum + result.resourceNodes.remaining,
    0,
  );
  const totalMaximum = successful.reduce(
    (sum, { result }) => sum + result.resourceNodes.maximum,
    0,
  );
  const completionRate = records.length === 0 ? 0 : natural.length / records.length;
  const expectedLaws = Object.values(CAUSAL_LAWS).flatMap((laws) => laws.map((law) => law.id));
  const decisiveWins = Object.values(winsByPlayer).reduce((sum, value) => sum + value, 0);
  const largestSideShare =
    decisiveWins === 0 ? 1 : Math.max(0, ...Object.values(winsByPlayer)) / decisiveWins;

  const gates: GateResult[] = [
    gate(
      "executed-all",
      records.length === options.matches,
      records.length,
      `${options.matches} matches`,
    ),
    gate(
      "no-execution-errors",
      successful.length === records.length,
      records.length - successful.length,
      "0 errors",
    ),
    gate(
      "clean-invariants",
      records.every((record) => record.result === undefined || record.result.invariantChecks >= 2),
      invariantChecks,
      "at least 2 checks per executed match",
    ),
    gate(
      "natural-completion-rate",
      completionRate >= 0.97,
      round(completionRate * 100, 2),
      ">= 97%",
    ),
    gate(
      "both-start-sides-win",
      natural.length < 20 || ((winsByPlayer["1"] ?? 0) > 0 && (winsByPlayer["2"] ?? 0) > 0),
      `P1 ${winsByPlayer["1"] ?? 0}, P2 ${winsByPlayer["2"] ?? 0}`,
      "both > 0 when at least 20 decisive matches",
    ),
    gate(
      "no-extreme-start-dominance",
      natural.length < 40 || largestSideShare <= 0.8,
      round(largestSideShare * 100, 2),
      "largest side <= 80% when at least 40 decisive matches",
    ),
    gate(
      "all-doctrines-covered",
      options.matches < DOCTRINES.length ||
        DOCTRINES.every((doctrine) => (doctrines[doctrine] ?? 0) > 0),
      Object.keys(doctrines).length,
      `${DOCTRINES.length} doctrines`,
    ),
    gate(
      "all-shipped-map-sizes-covered",
      options.matches < SHIPPED_MAP_SIZES.length ||
        SHIPPED_MAP_SIZES.every(({ width, height }) => (mapSizes[`${width}x${height}`] ?? 0) > 0),
      Object.keys(mapSizes).length,
      `${SHIPPED_MAP_SIZES.length} shipped sizes`,
    ),
    gate(
      "all-doctrine-pairs-covered",
      options.matches < DOCTRINES.length ** 2 ||
        DOCTRINES.every((left) =>
          DOCTRINES.every((right) => (doctrinePairs[`${left} vs ${right}`] ?? 0) > 0),
        ),
      Object.keys(doctrinePairs).length,
      `${DOCTRINES.length ** 2} ordered pairs`,
    ),
    gate(
      "all-laws-covered",
      options.matches < expectedLaws.length ||
        expectedLaws.every((law) => (selectedLaws[law] ?? 0) > 0),
      Object.keys(selectedLaws).length,
      `${expectedLaws.length} shipped laws`,
    ),
    gate("map-fairness", mapAuditFailures === 0, mapAuditFailures, "0 failed maps"),
    gate(
      "resource-sustainability",
      sustainabilityFailures === 0,
      sustainabilityFailures,
      "0 invalid/exhausted terminal economies",
    ),
    gate(
      "deterministic-replays",
      deterministic.length === Math.min(options.replaySample, options.matches) &&
        determinismFailures === 0,
      `${deterministic.length} checked, ${determinismFailures} failed`,
      `${Math.min(options.replaySample, options.matches)} checked, 0 failed`,
    ),
    gate(
      "active-ai",
      successful.every(({ result }) => result.commands > 0),
      commands,
      "> 0 commands in every match",
    ),
  ];

  return {
    requested: options.matches,
    executed: records.length,
    cleanMatches: records.filter(
      (record) => record.result !== undefined && record.violations.length === 0,
    ).length,
    failedMatches: records.filter(
      (record) => record.result === undefined || record.violations.length > 0,
    ).length,
    naturalCompletions: natural.length,
    stalemates,
    completionRate: round(completionRate, 6),
    winsByPlayer,
    routes,
    mapSizes,
    doctrines,
    doctrinePairs,
    selectedLaws,
    ticks: {
      minimum: ticks[0] ?? 0,
      median: percentile(ticks, 0.5),
      p95: percentile(ticks, 0.95),
      maximum: ticks.at(-1) ?? 0,
    },
    invariantChecks,
    commands,
    mapAuditFailures,
    sustainabilityFailures,
    determinismChecks: deterministic.length,
    determinismFailures,
    nodeRemainingFraction: totalMaximum === 0 ? 0 : round(totalRemaining / totalMaximum, 6),
    elapsedMilliseconds: round(elapsedMilliseconds, 3),
    gates,
    passed:
      records.every((record) => record.violations.length === 0) &&
      gates.every((item) => item.passed),
  };
}

function printSummary(report: TournamentReport): void {
  const { summary } = report;
  const status = summary.passed ? "PASS" : "FAIL";
  console.log(`\nAxiarch headless tournament — ${status}`);
  console.log(
    `Executed ${summary.executed}/${summary.requested} matches in ${round(summary.elapsedMilliseconds / 1000, 2)}s`,
  );
  console.log(
    `Natural completions ${summary.naturalCompletions} (${round(summary.completionRate * 100, 2)}%); stalemates ${summary.stalemates}`,
  );
  console.log(`Wins ${formatCounts(summary.winsByPlayer)}; routes ${formatCounts(summary.routes)}`);
  console.log(`Map sizes ${formatCounts(summary.mapSizes)}`);
  console.log(
    `Ticks min/median/p95/max ${summary.ticks.minimum}/${summary.ticks.median}/${summary.ticks.p95}/${summary.ticks.maximum}`,
  );
  console.log(
    `Invariants ${summary.invariantChecks}; commands ${summary.commands}; remaining node capacity ${round(summary.nodeRemainingFraction * 100, 2)}%`,
  );
  console.log(
    `Coverage: ${Object.keys(summary.doctrines).length} doctrines, ${Object.keys(summary.doctrinePairs).length} ordered doctrine pairs, ${Object.keys(summary.selectedLaws).length} laws`,
  );
  console.log(
    `Determinism ${summary.determinismChecks - summary.determinismFailures}/${summary.determinismChecks}; map failures ${summary.mapAuditFailures}; sustainability failures ${summary.sustainabilityFailures}`,
  );
  console.log("\nGates:");
  for (const item of summary.gates) {
    console.log(
      `  ${item.passed ? "PASS" : "FAIL"} ${item.id}: ${String(item.actual)} (expected ${item.expected})`,
    );
  }
  const failures = report.matches.filter((record) => record.violations.length > 0);
  if (failures.length > 0) {
    console.log("\nFirst failing seeds:");
    for (const record of failures.slice(0, 20)) {
      console.log(
        `  seed ${record.seed} [${record.doctrines.player1} vs ${record.doctrines.player2}]: ${record.violations.join("; ")}`,
      );
    }
  }
}

async function writeReport(outputPath: string, report: TournamentReport): Promise<void> {
  const resolved = path.resolve(outputPath);
  await mkdir(path.dirname(resolved), { recursive: true });
  await writeFile(resolved, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`\nJSON report: ${resolved}`);
}

function parseArguments(arguments_: string[]): RunnerOptions {
  const partial: Partial<RunnerOptions> = {};
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (argument === "--help" || argument === "-h") {
      printHelp();
      process.exit(0);
    } else if (argument === "--assert") {
      partial.assert = true;
    } else if (argument === "--matches") {
      partial.matches = integerArgument(arguments_, ++index, "--matches", 1, 10_000);
    } else if (argument === "--seed-offset") {
      partial.seedOffset = integerArgument(
        arguments_,
        ++index,
        "--seed-offset",
        -2_147_483_648,
        4_294_967_295,
      );
    } else if (argument === "--max-ticks") {
      partial.maxTicks = integerArgument(
        arguments_,
        ++index,
        "--max-ticks",
        1_200,
        TICKS_PER_SECOND * 60 * 90,
      );
    } else if (argument === "--invariant-interval") {
      partial.invariantInterval = integerArgument(
        arguments_,
        ++index,
        "--invariant-interval",
        1,
        5_000,
      );
    } else if (argument === "--replay-sample") {
      partial.replaySample = integerArgument(arguments_, ++index, "--replay-sample", 0, 10_000);
    } else if (argument === "--json") {
      const value = arguments_[++index];
      if (value === undefined || value.startsWith("--")) {
        throw new Error("--json requires a path");
      }
      partial.jsonPath = value;
    } else {
      throw new Error(`Unknown argument: ${argument ?? "<missing>"}`);
    }
  }
  const matches = partial.matches ?? 120;
  return {
    matches,
    seedOffset: partial.seedOffset ?? 0,
    maxTicks: partial.maxTicks ?? TICKS_PER_SECOND * 60 * 10,
    invariantInterval: partial.invariantInterval ?? 200,
    replaySample: partial.replaySample ?? Math.min(matches, Math.max(12, Math.ceil(matches / 10))),
    assert: partial.assert ?? false,
    ...(partial.jsonPath === undefined ? {} : { jsonPath: partial.jsonPath }),
  };
}

function integerArgument(
  arguments_: string[],
  index: number,
  name: string,
  minimum: number,
  maximum: number,
): number {
  const raw = arguments_[index];
  const value = Number(raw);
  if (raw === undefined || !Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer from ${minimum} through ${maximum}`);
  }
  return value;
}

function printHelp(): void {
  console.log(`Axiarch deterministic headless tournament

Usage:
  node --import tsx tools/simulate.ts [options]

Options:
  --matches N             complete matches to execute (default 120)
  --seed-offset N         first seed is N + 1 (default 0)
  --max-ticks N           per-match safety cap (default 12000)
  --invariant-interval N  ticks between explicit invariant checks (default 200)
  --replay-sample N       matches verified by twin + exact replay (default >=12 or 10%)
  --json PATH             write the complete machine-readable report
  --assert                exit non-zero if a quality gate fails
  --help                  show this message`);
}

function sampleIndices(matches: number, requested: number): Set<number> {
  const count = Math.min(matches, Math.max(0, requested));
  const indices = new Set<number>();
  for (let index = 0; index < count; index += 1) {
    indices.add(Math.min(matches - 1, Math.trunc((index * matches) / count)));
  }
  return indices;
}

function floodFill(start: Vec2, world: GeneratedWorld, width: number, height: number): Set<string> {
  const visited = new Set<string>();
  const queue: Vec2[] = [{ ...start }];
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const point = queue[cursor];
    if (point === undefined) continue;
    const key = positionKey(point);
    if (visited.has(key) || !inBounds(point, width, height)) continue;
    const tile = world.tiles[tileIndex(point, width)];
    if (tile === undefined || !TERRAIN_DEFINITIONS[tile.terrain].passable) {
      continue;
    }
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

function emptyStockpile(): ResourceStockpile {
  return { provisions: 0, timber: 0, ore: 0, insight: 0 };
}

function stockpileTotal(stockpile: ResourceStockpile): number {
  return RESOURCE_KINDS.reduce((sum, kind) => sum + stockpile[kind], 0);
}

function positionKey(position: Vec2): string {
  return `${position.x},${position.y}`;
}

function chebyshev(left: Vec2, right: Vec2): number {
  return Math.max(Math.abs(left.x - right.x), Math.abs(left.y - right.y));
}

function percentile(sorted: number[], proportion: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * proportion) - 1));
  return sorted[index] ?? 0;
}

function countBy(values: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return Object.fromEntries(
    Object.entries(counts).sort(([left], [right]) => left.localeCompare(right)),
  );
}

function gate(
  id: string,
  passed: boolean,
  actual: string | number | boolean,
  expected: string,
): GateResult {
  return { id, passed, actual, expected };
}

function formatCounts(counts: Record<string, number>): string {
  const entries = Object.entries(counts);
  return entries.length === 0
    ? "none"
    : entries.map(([key, value]) => `${key}=${value}`).join(", ");
}

function round(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

await main().catch((error: unknown) => {
  console.error(`Tournament runner failed: ${errorMessage(error)}`);
  process.exitCode = 1;
});
