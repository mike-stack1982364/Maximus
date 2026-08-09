import { describe, expect, it } from "vitest";
import { EPOCH_COSTS, UNIT_DEFINITIONS, type BuildingType, type UnitType } from "@axiarch/sim";
import { compactCost, trainingActionsForBuilding } from "../../apps/web/src/game/actionCatalog";

const BUILDINGS: readonly BuildingType[] = [
  "citadel",
  "dwelling",
  "storehouse",
  "barracks",
  "range",
  "stable",
  "workshop",
  "atlas",
  "watchtower",
  "beacon",
];

describe("client training catalog", () => {
  it("maps every authoritative producer rule to exactly one human action", () => {
    for (const building of BUILDINGS) {
      const actual = trainingActionsForBuilding(building)
        .map(({ unitType }) => unitType)
        .sort();
      const expected = (
        Object.entries(UNIT_DEFINITIONS) as [UnitType, (typeof UNIT_DEFINITIONS)[UnitType]][]
      )
        .filter(([, definition]) => definition.producer.includes(building))
        .map(([unitType]) => unitType)
        .sort();
      expect(actual, building).toEqual(expected);
    }
  });

  it("offers replacement scouts only from legal producers", () => {
    expect(trainingActionsForBuilding("citadel").map(({ unitType }) => unitType)).toContain(
      "scout",
    );
    expect(trainingActionsForBuilding("stable").map(({ unitType }) => unitType)).toContain("scout");
    expect(trainingActionsForBuilding("range").map(({ unitType }) => unitType)).not.toContain(
      "scout",
    );
  });

  it("rejects unknown and prototype-derived building names", () => {
    expect(trainingActionsForBuilding("toString")).toEqual([]);
    expect(trainingActionsForBuilding("__proto__")).toEqual([]);
    expect(trainingActionsForBuilding("unknown")).toEqual([]);
  });

  it("renders every authoritative epoch cost with explicit integers", () => {
    expect(compactCost(EPOCH_COSTS[2])).toBe("420 P 240 T 100 O 60 I");
    expect(compactCost(EPOCH_COSTS[3])).toBe("680 P 390 T 260 O 150 I");
    expect(compactCost(EPOCH_COSTS[4])).toBe("900 P 540 T 420 O 320 I");
  });
});
