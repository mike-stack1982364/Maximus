import type {
  BuildingType,
  CausalLawSnapshot,
  Epoch,
  LawFamily,
  ResourceStockpile,
  TerrainType,
  UnitType,
  WeatherType,
} from "@axiarch/protocol";

export interface UnitDefinition {
  name: string;
  role: UnitType;
  hp: number;
  attack: number;
  armor: number;
  speed: number;
  range: number;
  vision: number;
  cooldown: number;
  trainTicks: number;
  population: number;
  epoch: Epoch;
  cost: ResourceStockpile;
  counters: Partial<Record<UnitType | "building", number>>;
  producer: BuildingType[];
}

export interface BuildingDefinition {
  name: string;
  hp: number;
  armor: number;
  vision: number;
  buildTicks: number;
  epoch: Epoch;
  populationCap: number;
  supplyRadius: number;
  cost: ResourceStockpile;
}

export interface TerrainDefinition {
  movementCost: number;
  passable: boolean;
  defense: number;
}

export interface CausalLawDefinition {
  id: string;
  family: LawFamily;
  title: string;
  hiddenTitle: string;
  hint: string;
  effect: string;
  evidenceRequired: number;
  weather?: WeatherType;
}

const stockpile = (provisions = 0, timber = 0, ore = 0, insight = 0): ResourceStockpile => ({
  provisions,
  timber,
  ore,
  insight,
});

export const UNIT_DEFINITIONS: Readonly<Record<UnitType, UnitDefinition>> = {
  worker: {
    name: "Wayfinder",
    role: "worker",
    hp: 72,
    attack: 5,
    armor: 0,
    speed: 8,
    range: 1,
    vision: 6,
    cooldown: 30,
    trainTicks: 140,
    population: 1,
    epoch: 1,
    cost: stockpile(55),
    counters: {},
    producer: ["citadel"],
  },
  line: {
    name: "Linebound",
    role: "line",
    hp: 135,
    attack: 19,
    armor: 3,
    speed: 7,
    range: 1,
    vision: 6,
    cooldown: 24,
    trainTicks: 175,
    population: 1,
    epoch: 1,
    cost: stockpile(75, 20),
    counters: { skirmisher: 150, worker: 125 },
    producer: ["barracks"],
  },
  skirmisher: {
    name: "Arc Ranger",
    role: "skirmisher",
    hp: 82,
    attack: 18,
    armor: 1,
    speed: 7,
    range: 5,
    vision: 8,
    cooldown: 34,
    trainTicks: 190,
    population: 1,
    epoch: 1,
    cost: stockpile(45, 55),
    counters: { rider: 150, worker: 120 },
    producer: ["range"],
  },
  rider: {
    name: "Lancer",
    role: "rider",
    hp: 170,
    attack: 23,
    armor: 2,
    speed: 11,
    range: 1,
    vision: 7,
    cooldown: 27,
    trainTicks: 250,
    population: 2,
    epoch: 2,
    cost: stockpile(90, 35),
    counters: { line: 150, siege: 165 },
    producer: ["stable"],
  },
  guard: {
    name: "Bulwark",
    role: "guard",
    hp: 225,
    attack: 13,
    armor: 8,
    speed: 5,
    range: 1,
    vision: 5,
    cooldown: 30,
    trainTicks: 270,
    population: 2,
    epoch: 2,
    cost: stockpile(55, 35, 55),
    counters: { rider: 145, skirmisher: 125 },
    producer: ["barracks"],
  },
  siege: {
    name: "Rift Engine",
    role: "siege",
    hp: 165,
    attack: 58,
    armor: 2,
    speed: 3,
    range: 6,
    vision: 7,
    cooldown: 62,
    trainTicks: 390,
    population: 3,
    epoch: 3,
    cost: stockpile(35, 95, 105, 25),
    counters: { guard: 165, building: 190 },
    producer: ["workshop"],
  },
  scout: {
    name: "Veil Scout",
    role: "scout",
    hp: 78,
    attack: 9,
    armor: 1,
    speed: 14,
    range: 1,
    vision: 10,
    cooldown: 25,
    trainTicks: 155,
    population: 1,
    epoch: 1,
    cost: stockpile(55, 30),
    counters: { siege: 140, worker: 125 },
    producer: ["stable", "citadel"],
  },
};

export const BUILDING_DEFINITIONS: Readonly<Record<BuildingType, BuildingDefinition>> = {
  citadel: {
    name: "Origin Citadel",
    hp: 1_650,
    armor: 7,
    vision: 9,
    buildTicks: 800,
    epoch: 1,
    populationCap: 12,
    supplyRadius: 13,
    cost: stockpile(0, 450, 350),
  },
  dwelling: {
    name: "Kinstead",
    hp: 460,
    armor: 2,
    vision: 4,
    buildTicks: 185,
    epoch: 1,
    populationCap: 8,
    supplyRadius: 0,
    cost: stockpile(0, 90),
  },
  storehouse: {
    name: "Waystation",
    hp: 600,
    armor: 3,
    vision: 6,
    buildTicks: 230,
    epoch: 1,
    populationCap: 0,
    supplyRadius: 11,
    cost: stockpile(0, 115, 25),
  },
  barracks: {
    name: "Vanguard Hall",
    hp: 760,
    armor: 4,
    vision: 5,
    buildTicks: 285,
    epoch: 1,
    populationCap: 0,
    supplyRadius: 0,
    cost: stockpile(0, 145, 45),
  },
  range: {
    name: "Arc Lodge",
    hp: 650,
    armor: 3,
    vision: 7,
    buildTicks: 280,
    epoch: 1,
    populationCap: 0,
    supplyRadius: 0,
    cost: stockpile(0, 155, 35),
  },
  stable: {
    name: "Windfold",
    hp: 720,
    armor: 3,
    vision: 6,
    buildTicks: 335,
    epoch: 2,
    populationCap: 0,
    supplyRadius: 0,
    cost: stockpile(0, 180, 70),
  },
  workshop: {
    name: "Rift Foundry",
    hp: 780,
    armor: 4,
    vision: 5,
    buildTicks: 395,
    epoch: 3,
    populationCap: 0,
    supplyRadius: 0,
    cost: stockpile(0, 210, 120, 40),
  },
  watchtower: {
    name: "Far-Eye",
    hp: 510,
    armor: 5,
    vision: 12,
    buildTicks: 245,
    epoch: 1,
    populationCap: 0,
    supplyRadius: 5,
    cost: stockpile(0, 75, 85),
  },
  atlas: {
    name: "Living Atlas",
    hp: 570,
    armor: 3,
    vision: 8,
    buildTicks: 360,
    epoch: 2,
    populationCap: 0,
    supplyRadius: 0,
    cost: stockpile(0, 125, 65, 80),
  },
  beacon: {
    name: "Horizon Beacon",
    hp: 1_250,
    armor: 8,
    vision: 13,
    buildTicks: 950,
    epoch: 4,
    populationCap: 0,
    supplyRadius: 15,
    cost: stockpile(0, 310, 320, 300),
  },
};

export const TERRAIN_DEFINITIONS: Readonly<Record<TerrainType, TerrainDefinition>> = {
  unknown: { movementCost: 100, passable: false, defense: 0 },
  grass: { movementCost: 100, passable: true, defense: 0 },
  forest: { movementCost: 135, passable: true, defense: 10 },
  highland: { movementCost: 120, passable: true, defense: 15 },
  marsh: { movementCost: 165, passable: true, defense: -5 },
  water: { movementCost: 100, passable: false, defense: 0 },
  geothermal: { movementCost: 115, passable: true, defense: 5 },
};

export const EPOCH_COSTS: Readonly<Record<2 | 3 | 4, ResourceStockpile>> = {
  2: stockpile(420, 240, 100, 60),
  3: stockpile(680, 390, 260, 150),
  4: stockpile(900, 540, 420, 320),
};

export const EPOCH_RESEARCH_TICKS: Readonly<Record<2 | 3 | 4, number>> = {
  2: 600,
  3: 780,
  4: 960,
};

export const CAUSAL_LAWS: Readonly<Record<LawFamily, readonly CausalLawDefinition[]>> = {
  ecology: [
    {
      id: "hydrology-verdant-rain",
      family: "ecology",
      title: "Verdant Rain",
      hiddenTitle: "Hydrologic anomaly",
      hint: "Rain leaves some living deposits unusually vigorous.",
      effect: "Provision gathering and renewal are 50% stronger during rain.",
      evidenceRequired: 5,
      weather: "rain",
    },
    {
      id: "hydrology-siltways",
      family: "ecology",
      title: "Siltways",
      hiddenTitle: "Hydrologic anomaly",
      hint: "Wet ground seems to carry dispersed groups rather than trap them.",
      effect: "Open-formation movement ignores rain and marsh penalties.",
      evidenceRequired: 5,
      weather: "rain",
    },
    {
      id: "hydrology-skywell",
      family: "ecology",
      title: "Skywell Condensation",
      hiddenTitle: "Hydrologic anomaly",
      hint: "Charged deposits hum more loudly after precipitation.",
      effect: "Insight deposits regenerate and gather 45% faster during rain.",
      evidenceRequired: 5,
      weather: "rain",
    },
  ],
  material: [
    {
      id: "geology-resonant-heights",
      family: "material",
      title: "Resonant Heights",
      hiddenTitle: "Geologic anomaly",
      hint: "Impacts on high ground carry a second, delayed force.",
      effect: "Attacks made from highland tiles deal 20% more damage.",
      evidenceRequired: 6,
    },
    {
      id: "geology-deep-foundations",
      family: "material",
      title: "Deep Foundations",
      hiddenTitle: "Geologic anomaly",
      hint: "Stonework binds more tightly above old ridges.",
      effect: "Buildings on highland gain 20% armor and construct 20% faster.",
      evidenceRequired: 6,
    },
    {
      id: "geology-thermal-forge",
      family: "material",
      title: "Thermal Forge",
      hiddenTitle: "Geologic anomaly",
      hint: "Nearby vents seem to accelerate intricate fabrication.",
      effect: "Production within five tiles of geothermal ground is 25% faster.",
      evidenceRequired: 6,
    },
  ],
  weather: [
    {
      id: "atmosphere-gale-lanes",
      family: "weather",
      title: "Gale Lanes",
      hiddenTitle: "Atmospheric anomaly",
      hint: "Fast formations appear to find corridors inside strong winds.",
      effect: "Scouts and riders move 25% faster during gales.",
      evidenceRequired: 5,
      weather: "gale",
    },
    {
      id: "atmosphere-veiled-arcs",
      family: "weather",
      title: "Veiled Arcs",
      hiddenTitle: "Atmospheric anomaly",
      hint: "Projectiles emerge from mist with improbable precision.",
      effect: "Skirmishers gain one tile of range in mist while other vision contracts.",
      evidenceRequired: 5,
      weather: "mist",
    },
    {
      id: "atmosphere-thermal-lift",
      family: "weather",
      title: "Thermal Lift",
      hiddenTitle: "Atmospheric anomaly",
      hint: "Heat appears to lighten burdened supply lines.",
      effect: "Supplied units recover cohesion twice as fast during heat.",
      evidenceRequired: 5,
      weather: "heat",
    },
  ],
};

export function publicLawSnapshot(
  law: CausalLawDefinition,
  evidence: number,
  discovered: boolean,
  publicId = law.id,
): CausalLawSnapshot {
  return {
    id: publicId,
    ...(discovered && publicId !== law.id ? { revealedId: law.id } : {}),
    family: law.family,
    title: discovered ? law.title : law.hiddenTitle,
    hint: law.hint,
    discovered,
    evidence,
    evidenceRequired: law.evidenceRequired,
    ...(discovered ? { effect: law.effect } : {}),
  };
}
