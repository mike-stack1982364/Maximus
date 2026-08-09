import { describe, expect, it } from "vitest";
import { UNIT_DEFINITIONS, type UnitType } from "@axiarch/sim";
import { unitRoleCard } from "../../apps/web/src/game/roleGuide";

describe("learnable unit role cards", () => {
  it("publishes authoritative stats and guidance for every unit", () => {
    for (const [type, definition] of Object.entries(UNIT_DEFINITIONS) as [
      UnitType,
      (typeof UNIT_DEFINITIONS)[UnitType],
    ][]) {
      const card = unitRoleCard(type);
      expect(card, type).toMatchObject({
        name: definition.name,
        attack: definition.attack,
        armor: definition.armor,
        range: definition.range,
        speed: definition.speed,
      });
      expect(card?.summary.length, type).toBeGreaterThan(20);
    }
  });

  it("surfaces both sides of a known counter relation", () => {
    expect(unitRoleCard("line")?.favorable).toContain(UNIT_DEFINITIONS.skirmisher.name);
    expect(unitRoleCard("skirmisher")?.vulnerable).toContain(UNIT_DEFINITIONS.line.name);
  });

  it("rejects inherited and unknown unit names", () => {
    expect(unitRoleCard("toString")).toBeNull();
    expect(unitRoleCard("__proto__")).toBeNull();
  });
});
