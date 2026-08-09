import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

describe("repository content and provenance", () => {
  it("keeps JSON schemas strict, versioned, and parseable", () => {
    for (const filename of [
      "faction.schema.json",
      "law-pack.schema.json",
      "scenario.schema.json",
    ]) {
      const schema = readJson<Record<string, unknown>>(path.join("content/schema", filename));
      expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
      expect(schema.type).toBe("object");
      expect(schema.additionalProperties).toBe(false);
      expect(schema.required).toBeInstanceOf(Array);
      expect((schema.required as unknown[]).length).toBeGreaterThan(3);
    }
  });

  it("validates the example causal pack's bounds, evidence, signals, and counterplay", () => {
    const pack = readJson<LawPack>("content/examples/porous-rain.law-pack.json");
    expect(pack.schemaVersion).toBe(1);
    expect(pack.contentVersion).toBeGreaterThanOrEqual(1);
    expect(pack.id).toMatch(ID_PATTERN);
    expect(["material", "weather", "ecology"]).toContain(pack.family);
    expect(pack.signals.length).toBeGreaterThanOrEqual(2);
    expect(new Set(pack.signals.map((signal) => signal.id)).size).toBe(pack.signals.length);
    expect(new Set(pack.signals.map((signal) => signal.channel)).size).toBeGreaterThanOrEqual(
      pack.audit.minimumSignalChannels,
    );
    const signalIds = new Set(pack.signals.map((signal) => signal.id));
    const effectIds = new Set<string>();
    for (const effect of pack.effects) {
      expect(effect.id).toMatch(ID_PATTERN);
      expect(effectIds.has(effect.id)).toBe(false);
      effectIds.add(effect.id);
      expect(Number.isInteger(effect.valueBasisPoints)).toBe(true);
      expect(Math.abs(effect.valueBasisPoints)).toBeLessThanOrEqual(
        pack.audit.maxAbsoluteBasisPoints,
      );
      expect(effect.valueBasisPoints).toBeGreaterThanOrEqual(effect.minimumBasisPoints);
      expect(effect.valueBasisPoints).toBeLessThanOrEqual(effect.maximumBasisPoints);
      expect(effect.signalIds.length).toBeGreaterThanOrEqual(pack.audit.minimumSignalChannels);
      expect(effect.signalIds.every((id) => signalIds.has(id))).toBe(true);
    }
    expect(pack.evidence.clueThreshold).toBeLessThan(pack.evidence.supportedThreshold);
    expect(pack.evidence.supportedThreshold).toBeLessThan(pack.evidence.confirmedThreshold);
    expect(pack.counterplay.length).toBeGreaterThanOrEqual(2);
    expect(
      pack.counterplay.every(
        (counter) =>
          ID_PATTERN.test(counter.id) &&
          ID_PATTERN.test(counter.requiresReachableTag) &&
          counter.description.length > 0,
      ),
    ).toBe(true);
    expect(pack.audit.requiresSymmetricAccess).toBe(true);
    expect(pack.audit.recursiveTriggerDepth).toBe(0);
  });

  it("validates scenario and faction examples against current public vocabulary", () => {
    const scenario = readJson<Scenario>("content/examples/first-contact.scenario.json");
    expect(scenario.schemaVersion).toBe(1);
    expect(scenario.id).toMatch(ID_PATTERN);
    const shippedHorizons = new Map([
      ["40x30", 24_000],
      ["56x42", 36_000],
      ["72x54", 48_000],
    ]);
    const mapKey = `${scenario.map.width}x${scenario.map.height}`;
    expect(shippedHorizons.has(mapKey)).toBe(true);
    expect(scenario.limits.maxTicks).toBe(shippedHorizons.get(mapKey));
    expect(scenario.limits.maxEntities).toBeLessThanOrEqual(2_500);
    expect(new Set(scenario.players.map((player) => player.slot)).size).toBe(
      scenario.players.length,
    );
    expect(new Set(scenario.players.map((player) => player.team)).size).toBeGreaterThanOrEqual(2);
    const doctrines = new Set(["adaptive", "raider", "fortress", "investigator", "expansionist"]);
    expect(scenario.players.every((player) => doctrines.has(player.doctrine))).toBe(true);
    expect(new Set(scenario.lawFamilies)).toEqual(new Set(["material", "weather", "ecology"]));
    expect(new Set(scenario.victoryRoutes)).toEqual(
      new Set(["conquest", "convergence", "horizon"]),
    );

    const faction = readJson<Faction>("content/examples/concord.faction.json");
    expect(faction.id).toMatch(ID_PATTERN);
    expect(faction.openings.length).toBeGreaterThanOrEqual(3);
    expect(new Set(faction.openings).size).toBe(faction.openings.length);
    expect(faction.accessibilitySignals.length).toBeGreaterThanOrEqual(2);
    for (const modifier of faction.modifiers) {
      expect(modifier.id).toMatch(ID_PATTERN);
      expect(Number.isInteger(modifier.valueBasisPoints)).toBe(true);
      expect(Math.abs(modifier.valueBasisPoints)).toBeLessThanOrEqual(3_000);
      expect(modifier.tradeoff.length).toBeGreaterThan(0);
    }
  });

  it("verifies every shipped static media asset against its SHA-256 manifest entry", () => {
    const manifest = readJson<AssetManifest>("ASSET_MANIFEST.json");
    expect(manifest.version).toBe(1);
    const listed = new Set<string>();
    for (const asset of manifest.assets) {
      expect(asset.path).not.toContain("..");
      expect(listed.has(asset.path)).toBe(false);
      listed.add(asset.path);
      const absolute = path.join(ROOT, asset.path);
      expect(existsSync(absolute), `${asset.path} must exist`).toBe(true);
      const digest = createHash("sha256").update(readFileSync(absolute)).digest("hex");
      expect(digest).toBe(asset.sha256);
      expect(asset.creator.length).toBeGreaterThan(0);
      expect(asset.source.length).toBeGreaterThan(0);
      expect(asset.license.length).toBeGreaterThan(0);
    }
    const shippedMedia = listFiles("apps/web/public").filter((filename) =>
      /\.(?:svg|png|jpe?g|webp|gif|avif|mp3|ogg|wav|m4a|woff2?|ttf)$/i.test(filename),
    );
    expect(shippedMedia.sort()).toEqual([...listed].sort());
  });

  it("ships notices for every production runtime dependency", () => {
    const webPackage = readJson<{
      dependencies: Record<string, string>;
    }>("apps/web/package.json");
    const notices = readFileSync(path.join(ROOT, "THIRD_PARTY_NOTICES.md"), "utf8");
    const deployedNotices = readFileSync(
      path.join(ROOT, "apps/web/public/THIRD_PARTY_NOTICES.txt"),
      "utf8",
    );
    expect(webPackage.dependencies.phaser).toBe("4.2.1");
    for (const marker of [
      "Phaser 4.2.1",
      "eventemitter3 5.0.4",
      "Vite 8.2.1 runtime modulepreload polyfill",
      "Copyright (c) 2019-present, VoidZero Inc. and Vite contributors",
      "Permission is hereby granted, free of charge",
    ]) {
      expect(notices).toContain(marker);
      expect(deployedNotices.toLowerCase()).toContain(marker.toLowerCase());
    }
  });
});

function readJson<T>(filename: string): T {
  return JSON.parse(readFileSync(path.join(ROOT, filename), "utf8")) as T;
}

function listFiles(directory: string): string[] {
  const absolute = path.join(ROOT, directory);
  return readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
    const relative = path.posix.join(directory, entry.name);
    return entry.isDirectory() ? listFiles(relative) : [relative];
  });
}

interface LawPack {
  schemaVersion: number;
  contentVersion: number;
  id: string;
  family: string;
  signals: Array<{ id: string; channel: string }>;
  effects: Array<{
    id: string;
    valueBasisPoints: number;
    minimumBasisPoints: number;
    maximumBasisPoints: number;
    signalIds: string[];
  }>;
  evidence: {
    clueThreshold: number;
    supportedThreshold: number;
    confirmedThreshold: number;
  };
  counterplay: Array<{
    id: string;
    description: string;
    requiresReachableTag: string;
  }>;
  audit: {
    maxAbsoluteBasisPoints: number;
    requiresSymmetricAccess: boolean;
    recursiveTriggerDepth: number;
    minimumSignalChannels: number;
  };
}

interface Scenario {
  schemaVersion: number;
  id: string;
  map: { width: number; height: number };
  players: Array<{ slot: number; team: number; doctrine: string }>;
  lawFamilies: string[];
  victoryRoutes: string[];
  limits: { maxTicks: number; maxEntities: number; populationPerPlayer: number };
}

interface Faction {
  id: string;
  openings: string[];
  modifiers: Array<{
    id: string;
    valueBasisPoints: number;
    tradeoff: string;
  }>;
  accessibilitySignals: string[];
}

interface AssetManifest {
  version: number;
  assets: Array<{
    path: string;
    creator: string;
    source: string;
    license: string;
    sha256: string;
  }>;
}
