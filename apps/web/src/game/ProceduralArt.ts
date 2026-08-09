import Phaser from "phaser";

const TILE_SIZE = 48;

interface TilePalette {
  readonly base: number;
  readonly variation: number;
  readonly line: number;
  readonly accent: number;
}

const TILE_PALETTES: Readonly<Record<string, TilePalette>> = {
  plains: { base: 0x526942, variation: 0x60784c, line: 0x3f5735, accent: 0x8b9d61 },
  forest: { base: 0x294735, variation: 0x345841, line: 0x1e382a, accent: 0x66805a },
  water: { base: 0x214a51, variation: 0x285963, line: 0x183b43, accent: 0x64a0a3 },
  ridge: { base: 0x635f53, variation: 0x746f60, line: 0x49463f, accent: 0x9f9478 },
  wetland: { base: 0x3c6253, variation: 0x4b7562, line: 0x2c4e43, accent: 0x82a97e },
  sand: { base: 0x8a7751, variation: 0x9a875e, line: 0x6f5d42, accent: 0xc1a878 },
};

const PLAYER_COLORS = [0x97ac9d, 0xf0c873, 0xd86753, 0x77b9b1, 0xb48bd1] as const;

function hashNoise(x: number, y: number, salt: number): number {
  let value = Math.imul(x + salt, 374_761_393) ^ Math.imul(y - salt, 668_265_263);
  value = Math.imul(value ^ (value >>> 13), 1_274_126_177);
  return ((value ^ (value >>> 16)) >>> 0) / 4_294_967_295;
}

function terrainFamily(type: string): keyof typeof TILE_PALETTES {
  const value = type.toLowerCase();
  if (value.includes("water") || value.includes("river") || value.includes("lake")) return "water";
  if (value.includes("forest") || value.includes("grove")) return "forest";
  if (value.includes("ridge") || value.includes("rock") || value.includes("mountain"))
    return "ridge";
  if (value.includes("wet") || value.includes("marsh") || value.includes("lowland"))
    return "wetland";
  if (value.includes("sand") || value.includes("desert")) return "sand";
  return "plains";
}

export class ProceduralArt {
  static readonly tileSize = TILE_SIZE;

  static install(scene: Phaser.Scene): void {
    for (const [family, palette] of Object.entries(TILE_PALETTES)) {
      for (let variation = 0; variation < 4; variation += 1) {
        this.createTerrainTexture(scene, `terrain-${family}-${variation}`, palette, variation);
      }
    }
    for (let owner = 0; owner < PLAYER_COLORS.length; owner += 1) {
      const color = PLAYER_COLORS[owner] ?? PLAYER_COLORS[0];
      for (const type of ["worker", "scout", "line", "guard", "skirmisher", "rider", "siege"]) {
        this.createUnitTexture(scene, `unit-${owner}-${type}`, type, color);
      }
      for (const type of [
        "citadel",
        "dwelling",
        "storehouse",
        "barracks",
        "range",
        "stable",
        "workshop",
        "watchtower",
        "atlas",
        "beacon",
      ]) {
        this.createBuildingTexture(scene, `building-${owner}-${type}`, type, color);
      }
    }
    for (const type of ["provisions", "timber", "ore", "insight"])
      this.createResourceTexture(scene, `resource-${type}`, type);
    this.createMarkerTexture(scene);
  }

  static terrainTexture(type: string, x: number, y: number): string {
    const family = terrainFamily(type);
    return `terrain-${family}-${Math.floor(hashNoise(x, y, 91) * 4)}`;
  }

  static unitTexture(ownerId: number | null, type: string): string {
    return `unit-${Math.max(0, Math.min(PLAYER_COLORS.length - 1, ownerId ?? 0))}-${this.normalizeType(type)}`;
  }

  static buildingTexture(ownerId: number | null, type: string): string {
    return `building-${Math.max(0, Math.min(PLAYER_COLORS.length - 1, ownerId ?? 0))}-${this.normalizeBuilding(type)}`;
  }

  private static normalizeType(type: string): string {
    const normalized = type.toLowerCase();
    for (const value of ["worker", "scout", "line", "guard", "skirmisher", "rider", "siege"]) {
      if (normalized.includes(value)) return value;
    }
    return "line";
  }

  private static normalizeBuilding(type: string): string {
    const normalized = type.toLowerCase();
    if (
      normalized.includes("citadel") ||
      normalized.includes("command") ||
      normalized.includes("seat")
    )
      return "citadel";
    if (normalized.includes("dwelling") || normalized.includes("house")) return "dwelling";
    if (normalized.includes("storehouse") || normalized.includes("depot")) return "storehouse";
    if (normalized.includes("barracks")) return "barracks";
    if (normalized.includes("range")) return "range";
    if (normalized.includes("stable") || normalized.includes("mobility")) return "stable";
    if (normalized.includes("workshop") || normalized.includes("foundry")) return "workshop";
    if (
      normalized.includes("atlas") ||
      normalized.includes("archive") ||
      normalized.includes("observatory")
    )
      return "atlas";
    if (normalized.includes("tower") || normalized.includes("watch")) return "watchtower";
    if (
      normalized.includes("beacon") ||
      normalized.includes("landmark") ||
      normalized.includes("horizon")
    )
      return "beacon";
    return "dwelling";
  }

  private static createTerrainTexture(
    scene: Phaser.Scene,
    key: string,
    palette: TilePalette,
    variation: number,
  ): void {
    const graphics = new Phaser.GameObjects.Graphics(scene);
    graphics.fillStyle(palette.base, 1).fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    graphics.fillStyle(palette.variation, 0.46);
    for (let index = 0; index < 13; index += 1) {
      const x = hashNoise(index, variation, 17) * TILE_SIZE;
      const y = hashNoise(index, variation, 37) * TILE_SIZE;
      const radius = 1 + hashNoise(index, variation, 63) * 3;
      graphics.fillCircle(x, y, radius);
    }
    graphics.lineStyle(1, palette.line, 0.24).strokeRect(0, 0, TILE_SIZE, TILE_SIZE);
    if (key.includes("water")) {
      graphics.lineStyle(1, palette.accent, 0.32);
      for (let y = 10; y < TILE_SIZE; y += 14)
        graphics.lineBetween(6 + variation * 2, y, 27 + variation * 3, y - 3);
    } else if (key.includes("forest")) {
      graphics.fillStyle(palette.accent, 0.34);
      for (let index = 0; index < 4; index += 1)
        graphics.fillTriangle(
          8 + index * 11,
          35,
          13 + index * 11,
          19 + variation,
          19 + index * 11,
          35,
        );
    } else if (key.includes("ridge")) {
      graphics
        .lineStyle(2, palette.accent, 0.25)
        .lineBetween(4, 36, 22, 17)
        .lineBetween(22, 17, 44, 35);
    } else {
      graphics.lineStyle(1, palette.accent, 0.25);
      for (let index = 0; index < 6; index += 1) {
        const x = 5 + hashNoise(index, variation, 77) * 38;
        const y = 7 + hashNoise(index, variation, 89) * 34;
        graphics.lineBetween(x, y, x + 2, y - 4);
      }
    }
    graphics.generateTexture(key, TILE_SIZE, TILE_SIZE);
    graphics.destroy();
  }

  private static createUnitTexture(
    scene: Phaser.Scene,
    key: string,
    type: string,
    color: number,
  ): void {
    const size = type === "siege" ? 42 : type === "rider" ? 34 : 28;
    const graphics = new Phaser.GameObjects.Graphics(scene);
    graphics.fillStyle(0x000000, 0.28).fillEllipse(size / 2, size - 5, size * 0.75, 8);
    graphics.fillStyle(color, 1).lineStyle(2, 0x09110e, 0.9);
    if (type === "worker")
      graphics
        .fillCircle(size / 2, size / 2, size * 0.29)
        .strokeCircle(size / 2, size / 2, size * 0.29);
    else if (type === "scout")
      graphics
        .fillTriangle(size / 2, 3, size - 4, size - 5, 4, size - 5)
        .strokeTriangle(size / 2, 3, size - 4, size - 5, 4, size - 5);
    else if (type === "guard")
      graphics.fillRect(5, 5, size - 10, size - 10).strokeRect(5, 5, size - 10, size - 10);
    else if (type === "skirmisher")
      graphics
        .fillTriangle(3, size / 2, size - 4, 4, size - 4, size - 4)
        .strokeTriangle(3, size / 2, size - 4, 4, size - 4, size - 4);
    else if (type === "rider")
      graphics
        .fillEllipse(size / 2, size / 2, size - 5, size * 0.57)
        .strokeEllipse(size / 2, size / 2, size - 5, size * 0.57);
    else if (type === "siege") {
      graphics.fillRect(5, 7, size - 10, size - 15).strokeRect(5, 7, size - 10, size - 15);
      graphics
        .fillStyle(0x171d19, 1)
        .fillCircle(10, size - 7, 6)
        .fillCircle(size - 10, size - 7, 6);
      graphics.lineStyle(4, color, 1).lineBetween(size / 2, 8, size - 2, 1);
    } else
      graphics
        .fillTriangle(size / 2, 2, size - 3, size / 2, size / 2, size - 2)
        .fillTriangle(size / 2, 2, 3, size / 2, size / 2, size - 2)
        .strokeTriangle(size / 2, 2, size - 3, size / 2, size / 2, size - 2);
    graphics.fillStyle(0xf9e4a5, 0.85).fillCircle(size / 2, size * 0.38, Math.max(2, size * 0.08));
    graphics.generateTexture(key, size, size);
    graphics.destroy();
  }

  private static createBuildingTexture(
    scene: Phaser.Scene,
    key: string,
    type: string,
    color: number,
  ): void {
    const large = type === "citadel" || type === "beacon";
    const width = large ? 74 : 52;
    const height = large ? 76 : 54;
    const graphics = new Phaser.GameObjects.Graphics(scene);
    graphics.fillStyle(0x000000, 0.28).fillEllipse(width / 2, height - 6, width * 0.86, 10);
    {
      graphics
        .fillStyle(0x192820, 1)
        .lineStyle(2, 0x07100c, 1)
        .fillRect(6, 18, width - 12, height - 23)
        .strokeRect(6, 18, width - 12, height - 23);
      graphics
        .fillStyle(color, 1)
        .fillTriangle(2, 20, width / 2, 2, width - 2, 20)
        .lineStyle(2, 0x07100c, 1)
        .strokeTriangle(2, 20, width / 2, 2, width - 2, 20);
      if (type === "watchtower") graphics.fillRect(14, 8, width - 28, height - 13);
      if (type === "atlas")
        graphics.lineStyle(2, color, 0.8).strokeCircle(width / 2, height / 2 + 5, 10);
      if (type === "barracks")
        graphics
          .lineStyle(4, color, 0.8)
          .lineBetween(15, 29, width - 15, height - 10)
          .lineBetween(width - 15, 29, 15, height - 10);
      if (type === "range")
        graphics
          .lineStyle(2, color, 0.9)
          .strokeCircle(width / 2, height / 2 + 6, 10)
          .lineBetween(width / 2, 26, width / 2, height - 8);
      if (type === "stable")
        graphics.fillStyle(color, 0.8).fillCircle(width / 2, height / 2 + 6, 8);
      if (type === "workshop")
        graphics
          .fillStyle(0xee7a46, 0.85)
          .fillTriangle(width / 2, 26, width / 2 + 8, height - 10, width / 2 - 8, height - 10);
      if (type === "citadel" || type === "beacon")
        graphics.fillStyle(0xf2d68a, 0.95).fillCircle(width / 2, 30, 6);
    }
    graphics.generateTexture(key, width, height);
    graphics.destroy();
  }

  private static createResourceTexture(scene: Phaser.Scene, key: string, type: string): void {
    const colors: Readonly<Record<string, number>> = {
      provisions: 0xc9854c,
      timber: 0x42754d,
      ore: 0x899997,
      insight: 0xa87bcc,
    };
    const color = colors[type] ?? 0xffffff;
    const graphics = new Phaser.GameObjects.Graphics(scene);
    graphics.fillStyle(0x000000, 0.25).fillEllipse(20, 34, 30, 8);
    graphics.fillStyle(color, 1).lineStyle(2, 0x101813, 1);
    if (type === "timber") {
      graphics
        .fillRect(16, 15, 8, 20)
        .fillCircle(12, 14, 9)
        .fillCircle(25, 11, 11)
        .strokeCircle(25, 11, 11);
    } else if (type === "ore") {
      graphics.fillTriangle(5, 32, 14, 8, 25, 31).fillTriangle(17, 31, 29, 4, 36, 31);
    } else if (type === "insight") {
      graphics.fillCircle(20, 19, 13).lineStyle(2, 0xe2c5f0, 0.75).strokeCircle(20, 19, 8);
    } else {
      graphics.fillCircle(13, 21, 10).fillCircle(27, 18, 11).fillCircle(21, 10, 8);
    }
    graphics.generateTexture(key, 40, 40);
    graphics.destroy();
  }

  private static createMarkerTexture(scene: Phaser.Scene): void {
    const graphics = new Phaser.GameObjects.Graphics(scene);
    graphics.lineStyle(3, 0xf8d990, 1).strokeCircle(24, 24, 17);
    graphics.lineStyle(1, 0xffffff, 0.65).strokeCircle(24, 24, 22);
    graphics.generateTexture("order-marker", 48, 48);
    graphics.destroy();
  }
}
