import {
  UNIT_DEFINITIONS,
  type BuildingType,
  type Epoch,
  type ResourceStockpile,
  type UnitType,
} from "@axiarch/sim";

export interface TrainingActionDefinition {
  readonly id: `train-${UnitType}`;
  readonly unitType: UnitType;
  readonly label: string;
  readonly glyph: string;
  readonly shortcut: string;
  readonly cost: string;
  readonly resources: ResourceStockpile;
  readonly epoch: Epoch;
}

const UNIT_PRESENTATION: Readonly<Record<UnitType, { label: string; glyph: string }>> = {
  worker: { label: "Worker", glyph: "◇" },
  scout: { label: "Scout", glyph: "△" },
  line: { label: "Line", glyph: "▲" },
  guard: { label: "Guard", glyph: "■" },
  skirmisher: { label: "Skirmisher", glyph: "▷" },
  rider: { label: "Rider", glyph: "◒" },
  siege: { label: "Siege", glyph: "▰" },
};

const UNIT_ORDER: readonly UnitType[] = [
  "worker",
  "scout",
  "line",
  "guard",
  "skirmisher",
  "rider",
  "siege",
];

const BUILDING_TYPES: readonly BuildingType[] = [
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

// WASD remains exclusively available for camera travel.
const SHORTCUTS = ["Q", "E", "R", "T"] as const;

export function compactCost(resources: ResourceStockpile): string {
  const tokens = [
    [resources.provisions, "P"],
    [resources.timber, "T"],
    [resources.ore, "O"],
    [resources.insight, "I"],
  ] as const;
  return tokens
    .filter(([amount]) => amount > 0)
    .map(([amount, symbol]) => `${amount} ${symbol}`)
    .join(" ");
}

export function canonicalBuildingType(value: string): BuildingType | null {
  const normalized = value.toLowerCase().replace(/[_-]/g, "");
  return BUILDING_TYPES.find((candidate) => candidate === normalized) ?? null;
}

/**
 * Human training controls are derived from the simulation's producer rules. This
 * keeps UI affordances from drifting into commands the authoritative engine will
 * reject at execution time.
 */
export function trainingActionsForBuilding(value: string): readonly TrainingActionDefinition[] {
  const buildingType = canonicalBuildingType(value);
  if (!buildingType) return [];
  return UNIT_ORDER.filter((unitType) =>
    UNIT_DEFINITIONS[unitType].producer.includes(buildingType),
  ).map((unitType, index) => {
    const definition = UNIT_DEFINITIONS[unitType];
    const presentation = UNIT_PRESENTATION[unitType];
    return {
      id: `train-${unitType}`,
      unitType,
      label: presentation.label,
      glyph: presentation.glyph,
      shortcut: SHORTCUTS[index] ?? String(index + 1),
      cost: compactCost(definition.cost),
      resources: definition.cost,
      epoch: definition.epoch,
    };
  });
}
