import { UNIT_DEFINITIONS, type UnitType } from "@axiarch/sim";

export interface UnitRoleCard {
  readonly name: string;
  readonly summary: string;
  readonly attack: number;
  readonly armor: number;
  readonly range: number;
  readonly speed: number;
  readonly favorable: string;
  readonly vulnerable: string;
}

const ROLE_SUMMARIES: Readonly<Record<UnitType, string>> = {
  worker: "Builds and gathers; protect the economic line while reallocating around bottlenecks.",
  scout: "Fast reconnaissance with exceptional sight; avoids pitched combat.",
  line: "Reliable close infantry that pressures skirmishers and workers.",
  guard: "Slow armored screen that absorbs riders and ranged volleys.",
  skirmisher: "Ranged pressure that punishes riders before they close.",
  rider: "Fast flanker that breaks lines and hunts exposed siege.",
  siege: "Long-range demolition engine; devastating to structures, fragile when caught.",
};

const UNIT_TYPES = Object.keys(UNIT_DEFINITIONS) as UnitType[];

function percentage(multiplier: number): string {
  return `×${(multiplier / 100).toFixed(multiplier % 100 === 0 ? 0 : 2)}`;
}

function named(type: UnitType | "building"): string {
  return type === "building" ? "Buildings" : UNIT_DEFINITIONS[type].name;
}

export function unitRoleCard(value: string): UnitRoleCard | null {
  if (!Object.hasOwn(UNIT_DEFINITIONS, value)) return null;
  const type = value as UnitType;
  const definition = UNIT_DEFINITIONS[type];
  const favorable = Object.entries(definition.counters)
    .filter((entry): entry is [UnitType | "building", number] => (entry[1] ?? 0) > 100)
    .map(([target, multiplier]) => `${named(target)} ${percentage(multiplier)}`)
    .join(", ");
  const vulnerable = UNIT_TYPES.flatMap((attacker) => {
    const multiplier = UNIT_DEFINITIONS[attacker].counters[type] ?? 100;
    return multiplier > 100 ? [`${UNIT_DEFINITIONS[attacker].name} ${percentage(multiplier)}`] : [];
  }).join(", ");
  return {
    name: definition.name,
    summary: ROLE_SUMMARIES[type],
    attack: definition.attack,
    armor: definition.armor,
    range: definition.range,
    speed: definition.speed,
    favorable: favorable || "No damage bonus",
    vulnerable: vulnerable || "No explicit counter bonus",
  };
}
