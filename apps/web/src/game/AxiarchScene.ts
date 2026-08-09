import Phaser from "phaser";
import { EPOCH_COSTS } from "@axiarch/sim";
import { canonicalBuildingType, compactCost, trainingActionsForBuilding } from "./actionCatalog";
import { parseControlGroupKey } from "./controlGroups";
import type { PlayerSettings } from "./view";
import {
  type EntityView,
  type GameAction,
  type MapViewport,
  type ResourceKind,
  type WorldPoint,
  type WorldView,
} from "./view";
import { ProceduralArt } from "./ProceduralArt";
import { canonicalOwnedSelection, canonicalSelection } from "./selectionOrder";
import { ownerAssistSymbol } from "./visualLanguage";

export interface ContextOrderRequest {
  readonly entityIds: readonly number[];
  readonly point: WorldPoint;
  readonly target: EntityView | null;
  readonly queued: boolean;
}

export interface ActionRequest {
  readonly actionId: string;
  readonly entityIds: readonly number[];
  readonly point?: WorldPoint;
}

export interface AxiarchSceneCallbacks {
  readonly onSelectionChanged: (
    selection: readonly EntityView[],
    actions: readonly GameAction[],
  ) => void;
  readonly onContextOrder: (request: ContextOrderRequest) => void;
  readonly onAction: (request: ActionRequest) => void;
  readonly onPauseToggle: () => void;
  readonly onMenu: () => void;
  readonly onCommandHint: (message: string | null) => void;
}

interface EntityVisual {
  readonly sprite: Phaser.GameObjects.Image;
  readonly selection: Phaser.GameObjects.Ellipse;
  readonly healthBack: Phaser.GameObjects.Rectangle;
  readonly healthFill: Phaser.GameObjects.Rectangle;
  readonly label: Phaser.GameObjects.Text;
  readonly ownerMark: Phaser.GameObjects.Text;
  targetX: number;
  targetY: number;
  type: string;
  kind: string;
}

const PLAYER_ID = 1;
const CAMERA_SPEED = 690;
const MIN_ZOOM = 0.42;
const MAX_ZOOM = 1.65;

function shouldIgnoreGameplayKey(event: KeyboardEvent): boolean {
  if (document.querySelector('[role="dialog"]')) return true;
  const target = event.target;
  return (
    target instanceof Element &&
    target.closest("button, input, select, textarea, [contenteditable='true']") !== null
  );
}

const BUILD_ACTIONS: Readonly<Record<string, string>> = {
  "build-dwelling": "dwelling",
  "build-storehouse": "storehouse",
  "build-barracks": "barracks",
  "build-range": "range",
  "build-stable": "stable",
  "build-workshop": "workshop",
  "build-atlas": "atlas",
  "build-watchtower": "watchtower",
  "build-beacon": "beacon",
};

function normalizeBuilding(type: string): string {
  return type.toLowerCase().replace(/[_-]/g, "");
}

export class AxiarchScene extends Phaser.Scene {
  private worldView: WorldView | null = null;
  private settings: PlayerSettings;
  private readonly entityVisuals = new Map<number, EntityVisual>();
  private readonly tileImages = new Map<number, Phaser.GameObjects.Image>();
  private readonly previousHealth = new Map<number, number>();
  private readonly selectedIds = new Set<number>();
  private readonly controlGroups = new Map<number, readonly number[]>();
  private terrainLayer: Phaser.GameObjects.Layer | null = null;
  private fogGraphics: Phaser.GameObjects.Graphics | null = null;
  private weatherGraphics: Phaser.GameObjects.Graphics | null = null;
  private decorationGraphics: Phaser.GameObjects.Graphics | null = null;
  private objectiveGraphics: Phaser.GameObjects.Graphics | null = null;
  private selectionGraphics: Phaser.GameObjects.Graphics | null = null;
  private placementGhost: Phaser.GameObjects.Image | null = null;
  private orderMarker: Phaser.GameObjects.Image | null = null;
  private terrainSignature = "";
  private placementAction: string | null = null;
  private dragStart: Phaser.Math.Vector2 | null = null;
  private middleDragStart: Phaser.Math.Vector2 | null = null;
  private cameraDragStart: Phaser.Math.Vector2 | null = null;
  private lastPointerWorld = new Phaser.Math.Vector2();
  private lastFogTick = -1;
  private weatherSignature = "";
  private edgeScrollBlocked = false;
  private sceneReady = false;
  private keys: Record<string, Phaser.Input.Keyboard.Key> = {};

  constructor(
    private readonly callbacks: AxiarchSceneCallbacks,
    settings: PlayerSettings,
  ) {
    super({ key: "AxiarchWorld" });
    this.settings = settings;
  }

  create(): void {
    ProceduralArt.install(this);
    this.terrainLayer = this.add.layer().setDepth(0);
    this.decorationGraphics = this.add.graphics().setDepth(2);
    this.objectiveGraphics = this.add.graphics().setDepth(10);
    this.fogGraphics = this.add.graphics().setDepth(80).setBlendMode(Phaser.BlendModes.MULTIPLY);
    this.weatherGraphics = this.add.graphics().setDepth(70).setScrollFactor(0);
    this.selectionGraphics = this.add.graphics().setDepth(120);
    this.orderMarker = this.add
      .image(0, 0, "order-marker")
      .setDepth(125)
      .setVisible(false)
      .setAlpha(0.9);
    this.cameras.main.setBackgroundColor(0x06100c).setRoundPixels(true);
    this.configureInput();
    this.configureKeyboard();
    this.scale.on(Phaser.Scale.Events.RESIZE, () => {
      this.weatherSignature = "";
      if (this.worldView) this.renderWeather(this.worldView);
    });
    this.sceneReady = true;
    if (this.worldView) {
      this.terrainSignature = "";
      this.setWorld(this.worldView);
    }
  }

  override update(_time: number, delta: number): void {
    const camera = this.cameras.main;
    this.weatherGraphics?.setScale(1 / camera.zoom);
    const speed = (CAMERA_SPEED * delta) / 1_000 / camera.zoom;
    let velocityX = 0;
    let velocityY = 0;
    if (this.keys.W?.isDown || this.keys.UP?.isDown) velocityY -= speed;
    if (this.keys.S?.isDown || this.keys.DOWN?.isDown) velocityY += speed;
    if (this.keys.A?.isDown || this.keys.LEFT?.isDown) velocityX -= speed;
    if (this.keys.D?.isDown || this.keys.RIGHT?.isDown) velocityX += speed;

    if (this.settings.edgeScroll && !this.edgeScrollBlocked) {
      const pointer = this.input.activePointer;
      const margin = 13;
      if (pointer.x < margin) velocityX -= speed;
      if (pointer.x > this.scale.width - margin) velocityX += speed;
      if (pointer.y < margin) velocityY -= speed;
      if (pointer.y > this.scale.height - margin) velocityY += speed;
    }
    if (velocityX !== 0 || velocityY !== 0) {
      camera.scrollX += velocityX;
      camera.scrollY += velocityY;
    }

    const interpolation = this.settings.reducedMotion ? 1 : Math.min(1, delta * 0.014);
    for (const visual of this.entityVisuals.values()) {
      const x = Phaser.Math.Linear(visual.sprite.x, visual.targetX, interpolation);
      const y = Phaser.Math.Linear(visual.sprite.y, visual.targetY, interpolation);
      this.positionVisual(visual, x, y);
    }

    if (this.placementGhost) {
      const point = this.pointerWorldPoint(this.input.activePointer);
      const tileX = Math.floor(point.x / ProceduralArt.tileSize) + 0.5;
      const tileY = Math.floor(point.y / ProceduralArt.tileSize) + 0.5;
      this.placementGhost.setPosition(
        tileX * ProceduralArt.tileSize,
        tileY * ProceduralArt.tileSize,
      );
    }
  }

  setWorld(world: WorldView): void {
    this.worldView = world;
    if (!this.sceneReady) return;
    const signature = `${world.seed}:${world.width}:${world.height}`;
    if (signature !== this.terrainSignature) {
      this.terrainSignature = signature;
      this.renderTerrain(world);
      this.centerOnPlayer(world);
    } else {
      this.syncTerrainTextures(world);
    }
    this.syncEntities(world);
    this.renderWorldObjectives(world);
    this.renderWeather(world);
    if (world.tick - this.lastFogTick >= 5 || this.lastFogTick < 0) {
      this.renderFog(world);
      this.lastFogTick = world.tick;
    }
    this.pruneSelection(world);
  }

  setSettings(settings: PlayerSettings): void {
    this.settings = settings;
    if (this.worldView && this.sceneReady) this.syncEntities(this.worldView);
  }

  focusWorldPoint(point: WorldPoint): void {
    this.cameras.main.centerOn(
      (point.x + 0.5) * ProceduralArt.tileSize,
      (point.y + 0.5) * ProceduralArt.tileSize,
    );
  }

  getCameraViewport(): MapViewport {
    const view = this.cameras.main.worldView;
    return {
      x: view.x / ProceduralArt.tileSize,
      y: view.y / ProceduralArt.tileSize,
      width: view.width / ProceduralArt.tileSize,
      height: view.height / ProceduralArt.tileSize,
    };
  }

  performAction(actionId: string): void {
    if (actionId === "focus-seat") {
      const seat = this.worldView?.entities.find(
        ({ ownerId, type }) => ownerId === PLAYER_ID && normalizeBuilding(type).includes("citadel"),
      );
      if (seat) {
        this.selectedIds.clear();
        this.selectedIds.add(seat.id);
        this.refreshSelectionVisuals();
        this.emitSelection();
        this.focusWorldPoint(seat.position);
      }
      return;
    }
    if (actionId === "idle-worker") {
      this.selectNextIdleWorker();
      return;
    }
    if (actionId === "set-rally") {
      this.placementAction = actionId;
      this.callbacks.onCommandHint("Set a production rally point · Esc to cancel");
      return;
    }
    const buildingType = BUILD_ACTIONS[actionId];
    if (buildingType) {
      const owner = this.getSelection().find(({ ownerId }) => ownerId === PLAYER_ID);
      if (!owner) return;
      this.placementAction = actionId;
      this.placementGhost?.destroy();
      this.placementGhost = this.add
        .image(0, 0, ProceduralArt.buildingTexture(PLAYER_ID, buildingType))
        .setAlpha(0.58)
        .setTint(0xcff1cf)
        .setDepth(110);
      this.callbacks.onCommandHint(`Place ${buildingType}. Left-click to build · Esc to cancel`);
      return;
    }
    this.callbacks.onAction({
      actionId,
      entityIds: this.getOwnedSelection().map(({ id }) => id),
    });
  }

  getSelection(): readonly EntityView[] {
    const world = this.worldView;
    if (!world) return [];
    return canonicalSelection(world.entities, this.selectedIds);
  }

  private getOwnedSelection(): readonly EntityView[] {
    const world = this.worldView;
    if (!world) return [];
    return canonicalOwnedSelection(world.entities, this.selectedIds, PLAYER_ID);
  }

  getActions(): readonly GameAction[] {
    return this.actionsForSelection(this.getSelection());
  }

  clearSelection(): void {
    this.selectedIds.clear();
    this.refreshSelectionVisuals();
    this.emitSelection();
  }

  resetWorld(): void {
    this.terrainSignature = "";
    this.previousHealth.clear();
    this.controlGroups.clear();
    this.cancelPlacement();
    this.clearSelection();
  }

  private configureInput(): void {
    this.game.canvas.addEventListener("contextmenu", (event) => event.preventDefault());
    this.input.on(Phaser.Input.Events.POINTER_DOWN, (pointer: Phaser.Input.Pointer) => {
      this.lastPointerWorld.copy(this.pointerWorldPoint(pointer));
      if (pointer.middleButtonDown()) {
        this.middleDragStart = new Phaser.Math.Vector2(pointer.x, pointer.y);
        this.cameraDragStart = new Phaser.Math.Vector2(
          this.cameras.main.scrollX,
          this.cameras.main.scrollY,
        );
        return;
      }
      if (pointer.rightButtonDown()) {
        this.issueContextOrder(pointer);
        return;
      }
      if (this.placementAction) {
        this.commitPlacement(pointer);
        return;
      }
      this.dragStart = new Phaser.Math.Vector2(pointer.x, pointer.y);
      this.selectionGraphics?.clear();
    });
    this.input.on(Phaser.Input.Events.POINTER_MOVE, (pointer: Phaser.Input.Pointer) => {
      this.lastPointerWorld.copy(this.pointerWorldPoint(pointer));
      if (this.middleDragStart && this.cameraDragStart) {
        const camera = this.cameras.main;
        camera.scrollX =
          this.cameraDragStart.x - (pointer.x - this.middleDragStart.x) / camera.zoom;
        camera.scrollY =
          this.cameraDragStart.y - (pointer.y - this.middleDragStart.y) / camera.zoom;
        return;
      }
      if (this.dragStart && pointer.leftButtonDown())
        this.drawSelectionFrame(this.dragStart, new Phaser.Math.Vector2(pointer.x, pointer.y));
    });
    this.input.on(Phaser.Input.Events.POINTER_UP, (pointer: Phaser.Input.Pointer) => {
      if (this.middleDragStart) {
        this.middleDragStart = null;
        this.cameraDragStart = null;
        return;
      }
      if (!this.dragStart || pointer.button !== 0 || this.placementAction) return;
      const end = new Phaser.Math.Vector2(pointer.x, pointer.y);
      const distance = Phaser.Math.Distance.BetweenPoints(this.dragStart, end);
      if (distance > 8) this.selectInFrame(this.dragStart, end, pointer.event.shiftKey);
      else this.selectAt(pointer, pointer.event.shiftKey);
      this.dragStart = null;
      this.selectionGraphics?.clear();
    });
    this.input.on(
      Phaser.Input.Events.POINTER_WHEEL,
      (
        pointer: Phaser.Input.Pointer,
        _objects: readonly Phaser.GameObjects.GameObject[],
        _deltaX: number,
        deltaY: number,
      ) => {
        const camera = this.cameras.main;
        const before = camera.getWorldPoint(pointer.x, pointer.y);
        camera.zoom = Phaser.Math.Clamp(camera.zoom * (deltaY > 0 ? 0.9 : 1.1), MIN_ZOOM, MAX_ZOOM);
        const after = camera.getWorldPoint(pointer.x, pointer.y);
        camera.scrollX += before.x - after.x;
        camera.scrollY += before.y - after.y;
      },
    );
    this.input.on(Phaser.Input.Events.GAME_OUT, () => {
      this.edgeScrollBlocked = true;
    });
    this.input.on(Phaser.Input.Events.GAME_OVER, () => {
      this.edgeScrollBlocked = false;
    });
  }

  private configureKeyboard(): void {
    const keyboard = this.input.keyboard;
    if (!keyboard) return;
    this.keys = {
      W: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      A: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      S: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      D: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D),
      UP: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.UP),
      DOWN: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.DOWN),
      LEFT: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT),
      RIGHT: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT),
    };
    keyboard.on("keydown", (event: KeyboardEvent) => {
      if (shouldIgnoreGameplayKey(event)) return;
      const controlGroup = parseControlGroupKey(event);
      if (controlGroup) {
        event.preventDefault();
        if (controlGroup.mode === "assign") {
          this.controlGroups.set(controlGroup.group, [...this.selectedIds]);
          return;
        }
        const members = this.controlGroups.get(controlGroup.group) ?? [];
        this.selectedIds.clear();
        for (const id of members) {
          if (this.worldView?.entities.some((entity) => entity.id === id)) this.selectedIds.add(id);
        }
        this.refreshSelectionVisuals();
        this.emitSelection();
        return;
      }
      if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
      const key = event.key.toUpperCase();
      // HOME and PERIOD have global handlers below so they remain available
      // with an active selection; do not run their empty-selection actions twice.
      if (key === "HOME" || key === ".") return;
      const action = this.getActions().find(
        ({ shortcut, enabled }) => enabled && shortcut?.toUpperCase() === key,
      );
      if (action) this.performAction(action.id);
    });
    keyboard.on("keydown-SPACE", (event: KeyboardEvent) => {
      if (shouldIgnoreGameplayKey(event) || event.repeat) return;
      event.preventDefault();
      this.callbacks.onPauseToggle();
    });
    keyboard.on("keydown-ESC", () => {
      if (this.placementAction) this.cancelPlacement();
      else this.callbacks.onMenu();
    });
    keyboard.on("keydown-HOME", (event: KeyboardEvent) => {
      if (shouldIgnoreGameplayKey(event)) return;
      const seat = this.worldView?.entities.find(
        ({ ownerId, type }) => ownerId === PLAYER_ID && normalizeBuilding(type).includes("citadel"),
      );
      if (seat) this.focusWorldPoint(seat.position);
    });
    keyboard.on("keydown-PERIOD", (event: KeyboardEvent) => {
      if (shouldIgnoreGameplayKey(event)) return;
      this.selectNextIdleWorker();
    });
  }

  private renderTerrain(world: WorldView): void {
    this.terrainLayer?.removeAll(true);
    this.tileImages.clear();
    for (const cell of world.terrain) {
      const image = this.add
        .image(
          cell.x * ProceduralArt.tileSize,
          cell.y * ProceduralArt.tileSize,
          ProceduralArt.terrainTexture(cell.type, cell.x, cell.y),
        )
        .setOrigin(0)
        .setDepth(0);
      this.terrainLayer?.add(image);
      this.tileImages.set(cell.y * world.width + cell.x, image);
    }
    this.decorationGraphics?.clear();
    const graphics = this.decorationGraphics;
    if (graphics) {
      graphics.lineStyle(1, 0xd6c687, 0.055);
      for (let x = 0; x <= world.width; x += 4)
        graphics.lineBetween(
          x * ProceduralArt.tileSize,
          0,
          x * ProceduralArt.tileSize,
          world.height * ProceduralArt.tileSize,
        );
      for (let y = 0; y <= world.height; y += 4)
        graphics.lineBetween(
          0,
          y * ProceduralArt.tileSize,
          world.width * ProceduralArt.tileSize,
          y * ProceduralArt.tileSize,
        );
    }
    this.cameras.main.setBounds(
      0,
      0,
      world.width * ProceduralArt.tileSize,
      world.height * ProceduralArt.tileSize,
    );
  }

  private syncTerrainTextures(world: WorldView): void {
    for (const cell of world.terrain) {
      const image = this.tileImages.get(cell.y * world.width + cell.x);
      if (!image) continue;
      const texture = ProceduralArt.terrainTexture(cell.type, cell.x, cell.y);
      if (image.texture.key !== texture) image.setTexture(texture);
    }
  }

  private renderFog(world: WorldView): void {
    const graphics = this.fogGraphics;
    if (!graphics) return;
    graphics.clear();
    for (const cell of world.terrain) {
      if (cell.visible) continue;
      graphics.fillStyle(0x020806, cell.explored ? 0.48 : 0.96);
      graphics.fillRect(
        cell.x * ProceduralArt.tileSize,
        cell.y * ProceduralArt.tileSize,
        ProceduralArt.tileSize + 1,
        ProceduralArt.tileSize + 1,
      );
    }
  }

  private renderWeather(world: WorldView): void {
    const current = world.weather.split("·")[0]?.trim().toLowerCase() ?? "clear";
    const signature = `${world.seed}:${current}:${this.scale.width}:${this.scale.height}`;
    if (signature === this.weatherSignature) return;
    this.weatherSignature = signature;
    const graphics = this.weatherGraphics;
    if (!graphics) return;
    const width = this.scale.width * MAX_ZOOM;
    const height = this.scale.height * MAX_ZOOM;
    graphics.clear();
    if (current === "rain") {
      graphics.fillStyle(0x315b67, 0.08).fillRect(0, 0, width, height);
      graphics.lineStyle(1, 0xa6d1d5, 0.2);
      for (let index = 0; index < 74; index += 1) {
        const x = (index * 137 + world.seed * 17) % width;
        const y = (index * 83 + world.seed * 7) % height;
        graphics.lineBetween(x, y, x - 18, y + 42);
      }
    } else if (current === "mist") {
      graphics.fillStyle(0xc4d4c9, 0.09).fillRect(0, 0, width, height);
      graphics.lineStyle(32, 0xd5e0d8, 0.035);
      for (let y = 80; y < height; y += 180) graphics.lineBetween(0, y, width, y + 50);
    } else if (current === "gale") {
      graphics.fillStyle(0x294c49, 0.045).fillRect(0, 0, width, height);
      graphics.lineStyle(2, 0xb8d7cc, 0.12);
      for (let y = 35; y < height; y += 95) graphics.lineBetween(0, y, width, y - 120);
    } else if (current === "heat") {
      graphics.fillStyle(0xc66d3f, 0.055).fillRect(0, 0, width, height);
      graphics.lineStyle(2, 0xf2bd76, 0.075);
      for (let x = 50; x < width; x += 130) graphics.lineBetween(x, 0, x + 70, height);
    }
  }

  private renderWorldObjectives(world: WorldView): void {
    const graphics = this.objectiveGraphics;
    if (!graphics) return;
    graphics.clear();
    for (const objective of world.objectives) {
      if (!objective.position) continue;
      const x = (objective.position.x + 0.5) * ProceduralArt.tileSize;
      const y = (objective.position.y + 0.5) * ProceduralArt.tileSize;
      const color = objective.complete ? 0x78c99a : objective.progress > 0 ? 0xf0ca76 : 0x78b9b4;
      graphics.fillStyle(color, 0.1).fillCircle(x, y, 42);
      graphics.lineStyle(3, color, 0.75).strokeCircle(x, y, 27);
      graphics.lineStyle(1, 0xf4e6b0, 0.5).strokeCircle(x, y, 36);
      graphics.fillStyle(color, 0.85).fillTriangle(x, y - 13, x + 11, y + 8, x - 11, y + 8);
    }
  }

  private syncEntities(world: WorldView): void {
    const present = new Set<number>();
    for (const entity of world.entities) {
      present.add(entity.id);
      let visual = this.entityVisuals.get(entity.id);
      if (!visual) {
        visual = this.createEntityVisual(entity);
        this.entityVisuals.set(entity.id, visual);
      }
      const targetX = (entity.position.x + 0.5) * ProceduralArt.tileSize;
      const targetY = (entity.position.y + 0.5) * ProceduralArt.tileSize;
      visual.targetX = targetX;
      visual.targetY = targetY;
      const previousHp = this.previousHealth.get(entity.id);
      if (previousHp !== undefined && entity.hp < previousHp && entity.visible) {
        visual.sprite.setTint(0xff9b7d);
        this.time.delayedCall(110, () => visual?.sprite.clearTint());
        if (
          this.settings.screenShake &&
          !this.settings.reducedMotion &&
          (entity.ownerId === PLAYER_ID || this.selectedIds.has(entity.id))
        ) {
          this.cameras.main.shake(80, 0.0015);
        }
      }
      this.previousHealth.set(entity.id, entity.hp);
      visual.sprite
        .setVisible(entity.visible || (entity.kind === "building" && entity.explored))
        .setAlpha(entity.visible ? 1 : 0.34);
      visual.selection.setVisible(entity.visible && this.selectedIds.has(entity.id));
      visual.healthBack.setVisible(
        entity.visible && (this.selectedIds.has(entity.id) || entity.hp < entity.maxHp),
      );
      visual.healthFill
        .setVisible(visual.healthBack.visible)
        .setScale(Math.max(0, entity.hp / Math.max(1, entity.maxHp)), 1);
      visual.label
        .setVisible(entity.visible && this.cameras.main.zoom > 1.18)
        .setText(entity.kind === "resource" ? String(entity.amount ?? "") : "");
      visual.ownerMark
        .setText(ownerAssistSymbol(entity.ownerId, PLAYER_ID))
        .setVisible(this.settings.colorAssist && entity.visible && entity.ownerId !== null);
      if (visual.type !== entity.type || visual.kind !== entity.kind) {
        visual.sprite.setTexture(this.textureForEntity(entity));
        visual.type = entity.type;
        visual.kind = entity.kind;
      }
    }
    for (const [id, visual] of this.entityVisuals) {
      if (present.has(id)) continue;
      visual.sprite.destroy();
      visual.selection.destroy();
      visual.healthBack.destroy();
      visual.healthFill.destroy();
      visual.label.destroy();
      visual.ownerMark.destroy();
      this.entityVisuals.delete(id);
      this.previousHealth.delete(id);
      this.selectedIds.delete(id);
    }
  }

  private createEntityVisual(entity: EntityView): EntityVisual {
    const x = (entity.position.x + 0.5) * ProceduralArt.tileSize;
    const y = (entity.position.y + 0.5) * ProceduralArt.tileSize;
    const texture = this.textureForEntity(entity);
    const selection = this.add
      .ellipse(
        x,
        y + 8,
        Math.max(28, entity.radius * ProceduralArt.tileSize * 2),
        Math.max(14, entity.radius * ProceduralArt.tileSize),
        0x000000,
        0,
      )
      .setStrokeStyle(2, entity.ownerId === PLAYER_ID ? 0xffdb83 : 0xef7058, 0.95)
      .setDepth(19)
      .setVisible(false);
    const sprite = this.add.image(x, y, texture).setDepth(20 + y / 10_000);
    const barWidth = entity.kind === "building" ? 45 : 25;
    const healthBack = this.add
      .rectangle(x, y - sprite.height * 0.62, barWidth, 4, 0x08100c, 0.9)
      .setDepth(31)
      .setVisible(false);
    const healthFill = this.add
      .rectangle(
        x - barWidth / 2,
        y - sprite.height * 0.62,
        barWidth,
        3,
        entity.ownerId === PLAYER_ID ? 0x83cc93 : 0xe16c58,
        1,
      )
      .setOrigin(0, 0.5)
      .setDepth(32)
      .setVisible(false);
    const label = this.add
      .text(x, y + sprite.height * 0.55, "", {
        color: "#f7e6ae",
        fontFamily: "system-ui",
        fontSize: "9px",
        stroke: "#06100c",
        strokeThickness: 3,
      })
      .setOrigin(0.5, 0)
      .setDepth(33)
      .setVisible(false);
    const ownerMark = this.add
      .text(x, y, ownerAssistSymbol(entity.ownerId, PLAYER_ID), {
        color: "#fff1bb",
        fontFamily: "system-ui",
        fontSize: entity.kind === "building" ? "15px" : "11px",
        fontStyle: "bold",
        stroke: "#06100c",
        strokeThickness: 4,
      })
      .setOrigin(0.5, 0.5)
      .setDepth(34)
      .setVisible(this.settings.colorAssist && entity.visible && entity.ownerId !== null);
    return {
      sprite,
      selection,
      healthBack,
      healthFill,
      label,
      ownerMark,
      targetX: x,
      targetY: y,
      type: entity.type,
      kind: entity.kind,
    };
  }

  private textureForEntity(entity: EntityView): string {
    if (entity.kind === "unit") return ProceduralArt.unitTexture(entity.ownerId, entity.type);
    if (entity.kind === "building")
      return ProceduralArt.buildingTexture(entity.ownerId, entity.type);
    return `resource-${entity.resourceKind ?? "provisions"}`;
  }

  private positionVisual(visual: EntityVisual, x: number, y: number): void {
    visual.sprite.setPosition(x, y).setDepth(20 + y / 10_000);
    visual.selection.setPosition(x, y + 8);
    const barY = y - visual.sprite.height * 0.62;
    visual.healthBack.setPosition(x, barY);
    visual.healthFill.setPosition(x - visual.healthBack.width / 2, barY);
    visual.label.setPosition(x, y + visual.sprite.height * 0.55);
    visual.ownerMark.setPosition(x, y - visual.sprite.height * 0.42);
  }

  private selectAt(pointer: Phaser.Input.Pointer, additive: boolean): void {
    const point = this.pointerToMapPoint(pointer);
    const candidates =
      this.worldView?.entities
        .filter(({ visible }) => visible)
        .map((entity) => ({
          entity,
          distance: Phaser.Math.Distance.Squared(
            point.x,
            point.y,
            entity.position.x,
            entity.position.y,
          ),
        }))
        .filter(({ entity, distance }) => distance <= Math.max(0.65, entity.radius) ** 2)
        .sort(
          (left, right) => left.distance - right.distance || left.entity.id - right.entity.id,
        ) ?? [];
    const selected = candidates[0]?.entity;
    if (!additive) this.selectedIds.clear();
    if (selected) {
      if (additive && this.selectedIds.has(selected.id)) this.selectedIds.delete(selected.id);
      else this.selectedIds.add(selected.id);
    }
    this.refreshSelectionVisuals();
    this.emitSelection();
  }

  private selectInFrame(
    start: Phaser.Math.Vector2,
    end: Phaser.Math.Vector2,
    additive: boolean,
  ): void {
    const camera = this.cameras.main;
    const first = camera.getWorldPoint(start.x, start.y);
    const second = camera.getWorldPoint(end.x, end.y);
    const left = Math.min(first.x, second.x) / ProceduralArt.tileSize - 0.5;
    const right = Math.max(first.x, second.x) / ProceduralArt.tileSize - 0.5;
    const top = Math.min(first.y, second.y) / ProceduralArt.tileSize - 0.5;
    const bottom = Math.max(first.y, second.y) / ProceduralArt.tileSize - 0.5;
    if (!additive) this.selectedIds.clear();
    const matches =
      this.worldView?.entities.filter(
        ({ visible, ownerId, kind, position }) =>
          visible &&
          ownerId === PLAYER_ID &&
          kind !== "resource" &&
          position.x >= left &&
          position.x <= right &&
          position.y >= top &&
          position.y <= bottom,
      ) ?? [];
    const units = matches.filter(({ kind }) => kind === "unit");
    for (const entity of units.length > 0 ? units : matches) this.selectedIds.add(entity.id);
    this.refreshSelectionVisuals();
    this.emitSelection();
  }

  private drawSelectionFrame(start: Phaser.Math.Vector2, end: Phaser.Math.Vector2): void {
    const camera = this.cameras.main;
    const first = camera.getWorldPoint(start.x, start.y);
    const second = camera.getWorldPoint(end.x, end.y);
    const x = Math.min(first.x, second.x);
    const y = Math.min(first.y, second.y);
    const width = Math.abs(first.x - second.x);
    const height = Math.abs(first.y - second.y);
    this.selectionGraphics
      ?.clear()
      .fillStyle(0xeac671, 0.09)
      .fillRect(x, y, width, height)
      .lineStyle(1, 0xf6dc9a, 0.85)
      .strokeRect(x, y, width, height);
  }

  private issueContextOrder(pointer: Phaser.Input.Pointer): void {
    const owned = this.getSelection().filter(({ ownerId }) => ownerId === PLAYER_ID);
    if (owned.length === 0) return;
    const point = this.pointerToMapPoint(pointer);
    const target = this.findTarget(point);
    this.callbacks.onContextOrder({
      entityIds: owned.map(({ id }) => id),
      point,
      target,
      queued: pointer.event.shiftKey,
    });
    this.showOrderMarker(
      point,
      target?.ownerId === PLAYER_ID ? 0x83cf94 : target ? 0xec765d : 0xf2d17f,
    );
  }

  private commitPlacement(pointer: Phaser.Input.Pointer): void {
    const actionId = this.placementAction;
    if (!actionId) return;
    const point = this.pointerToMapPoint(pointer);
    this.callbacks.onAction({
      actionId,
      entityIds: this.getOwnedSelection().map(({ id }) => id),
      point: { x: Math.floor(point.x), y: Math.floor(point.y) },
    });
    if (!pointer.event.shiftKey) this.cancelPlacement();
  }

  private cancelPlacement(): void {
    this.placementAction = null;
    this.placementGhost?.destroy();
    this.placementGhost = null;
    this.callbacks.onCommandHint(null);
  }

  private findTarget(point: WorldPoint): EntityView | null {
    const candidates =
      this.worldView?.entities
        .filter(({ visible }) => visible)
        .map((entity) => ({
          entity,
          distance: Phaser.Math.Distance.Squared(
            point.x,
            point.y,
            entity.position.x,
            entity.position.y,
          ),
        }))
        .filter(({ entity, distance }) => distance <= Math.max(0.7, entity.radius) ** 2)
        .sort(
          (left, right) => left.distance - right.distance || left.entity.id - right.entity.id,
        ) ?? [];
    return candidates[0]?.entity ?? null;
  }

  private showOrderMarker(point: WorldPoint, tint: number): void {
    const marker = this.orderMarker;
    if (!marker) return;
    marker
      .setPosition(
        (point.x + 0.5) * ProceduralArt.tileSize,
        (point.y + 0.5) * ProceduralArt.tileSize,
      )
      .setTint(tint)
      .setScale(0.65)
      .setAlpha(0.95)
      .setVisible(true);
    this.tweens.killTweensOf(marker);
    if (this.settings.reducedMotion) {
      this.time.delayedCall(350, () => marker.setVisible(false));
    } else {
      this.tweens.add({
        targets: marker,
        scale: 1.15,
        alpha: 0,
        duration: 480,
        ease: "Cubic.easeOut",
        onComplete: () => marker.setVisible(false),
      });
    }
  }

  private refreshSelectionVisuals(): void {
    for (const [id, visual] of this.entityVisuals)
      visual.selection.setVisible(this.selectedIds.has(id) && visual.sprite.visible);
  }

  private pruneSelection(world: WorldView): void {
    let changed = false;
    for (const id of this.selectedIds) {
      if (world.entities.some((entity) => entity.id === id)) continue;
      this.selectedIds.delete(id);
      changed = true;
    }
    if (changed) this.emitSelection();
  }

  private emitSelection(): void {
    const selection = this.getSelection();
    this.callbacks.onSelectionChanged(selection, this.actionsForSelection(selection));
  }

  private actionsForSelection(selection: readonly EntityView[]): readonly GameAction[] {
    if (selection.length === 0)
      return [
        { id: "focus-seat", label: "Command Seat", glyph: "⌂", shortcut: "Home", enabled: true },
        { id: "idle-worker", label: "Idle Worker", glyph: "◇", shortcut: ".", enabled: true },
      ];
    const owned = selection.filter(({ ownerId }) => ownerId === PLAYER_ID);
    if (owned.length === 0) return [];
    if (owned.some(({ kind, type }) => kind === "unit" && type.toLowerCase().includes("worker"))) {
      return [
        {
          id: "build-dwelling",
          label: "Dwelling",
          glyph: "⌂",
          shortcut: "Q",
          cost: "90 T",
          enabled: this.canAfford({ timber: 90 }),
        },
        {
          id: "build-storehouse",
          label: "Waystation",
          glyph: "▣",
          shortcut: "F",
          cost: "115 T 25 O",
          enabled: this.canAfford({ timber: 115, ore: 25 }),
        },
        {
          id: "build-barracks",
          label: "Barracks",
          glyph: "⚔",
          shortcut: "R",
          cost: "145 T 45 O",
          enabled: this.canAfford({ timber: 145, ore: 45 }),
        },
        {
          id: "build-range",
          label: "Range",
          glyph: "⌁",
          shortcut: "T",
          cost: "155 T 35 O",
          enabled: this.canAfford({ timber: 155, ore: 35 }),
        },
        {
          id: "build-stable",
          label: "Stable",
          glyph: "◒",
          shortcut: "Y",
          cost: "180 T 70 O",
          enabled: this.canAfford({ timber: 180, ore: 70 }, 2),
        },
        {
          id: "build-workshop",
          label: "Rift Foundry",
          glyph: "△",
          shortcut: "U",
          cost: "210 T 120 O 40 I",
          enabled: this.canAfford({ timber: 210, ore: 120, insight: 40 }, 3),
        },
        {
          id: "build-atlas",
          label: "Living Atlas",
          glyph: "◎",
          shortcut: "I",
          cost: "125 T 65 O 80 I",
          enabled: this.canAfford({ timber: 125, ore: 65, insight: 80 }, 2),
        },
        {
          id: "build-watchtower",
          label: "Far-Eye",
          glyph: "▥",
          shortcut: "O",
          cost: "75 T 85 O",
          enabled: this.canAfford({ timber: 75, ore: 85 }),
        },
        {
          id: "build-beacon",
          label: "Horizon Beacon",
          glyph: "✦",
          shortcut: "P",
          cost: "310 T 320 O 300 I",
          enabled: this.canAfford({ timber: 310, ore: 320, insight: 300 }, 4),
        },
      ];
    }
    const lead = owned[0]!;
    const type = normalizeBuilding(lead.type);
    if (lead.kind === "building") {
      const buildingType = canonicalBuildingType(type);
      const trainingActions = trainingActionsForBuilding(type).map(
        ({ resources, epoch, unitType: _unitType, ...action }) => ({
          ...action,
          enabled: this.canTrain(resources, epoch),
        }),
      );
      const actions: GameAction[] = [...trainingActions];
      if (buildingType === "citadel") {
        actions.push({
          id: "advance-epoch",
          label: "Advance",
          glyph: "✦",
          shortcut: "T",
          cost: this.advanceCost(),
          enabled: this.canAdvance(),
        });
      }
      if (trainingActions.length > 0) {
        actions.push(
          { id: "set-rally", label: "Rally", glyph: "⚑", shortcut: "R", enabled: true },
          {
            id: "cancel-queue",
            label: "Cancel",
            glyph: "×",
            shortcut: "X",
            enabled: (lead.queue?.length ?? 0) > 0,
          },
        );
      }
      return actions;
    }
    return [
      { id: "formation-line", label: "Line", glyph: "━", shortcut: "Z", enabled: true },
      { id: "formation-loose", label: "Loose", glyph: "⠂", shortcut: "X", enabled: true },
      { id: "formation-wedge", label: "Wedge", glyph: "∨", shortcut: "C", enabled: true },
      { id: "formation-hold", label: "Hold", glyph: "▣", shortcut: "V", enabled: true },
    ];
  }

  private centerOnPlayer(world: WorldView): void {
    const seat = world.entities.find(
      ({ ownerId, type }) => ownerId === PLAYER_ID && normalizeBuilding(type).includes("citadel"),
    );
    if (seat) this.focusWorldPoint(seat.position);
    else
      this.cameras.main.centerOn(
        world.width * ProceduralArt.tileSize * 0.25,
        world.height * ProceduralArt.tileSize * 0.5,
      );
    this.cameras.main.setZoom(0.86);
  }

  private pointerWorldPoint(pointer: Phaser.Input.Pointer): Phaser.Math.Vector2 {
    return this.cameras.main.getWorldPoint(pointer.x, pointer.y);
  }

  private pointerToMapPoint(pointer: Phaser.Input.Pointer): WorldPoint {
    const point = this.pointerWorldPoint(pointer);
    return {
      x: Phaser.Math.Clamp(
        point.x / ProceduralArt.tileSize - 0.5,
        0,
        Math.max(0, (this.worldView?.width ?? 1) - 1),
      ),
      y: Phaser.Math.Clamp(
        point.y / ProceduralArt.tileSize - 0.5,
        0,
        Math.max(0, (this.worldView?.height ?? 1) - 1),
      ),
    };
  }

  private selectNextIdleWorker(): void {
    const workers =
      this.worldView?.entities.filter(
        ({ ownerId, type, order }) =>
          ownerId === PLAYER_ID && type.toLowerCase().includes("worker") && order === "idle",
      ) ?? [];
    if (workers.length === 0) return;
    const current = workers.findIndex(({ id }) => this.selectedIds.has(id));
    const next = workers[(current + 1) % workers.length];
    if (!next) return;
    this.selectedIds.clear();
    this.selectedIds.add(next.id);
    this.refreshSelectionVisuals();
    this.emitSelection();
    this.focusWorldPoint(next.position);
  }

  private canAfford(cost: Partial<Record<ResourceKind, number>>, minimumEpoch = 1): boolean {
    const player = this.worldView?.players.find(({ id }) => id === PLAYER_ID);
    if (!player || player.epoch < minimumEpoch) {
      return false;
    }
    return (Object.entries(cost) as Array<[ResourceKind, number]>).every(
      ([kind, amount]) => player.resources[kind] >= amount,
    );
  }

  private canAdvance(): boolean {
    const player = this.worldView?.players.find(({ id }) => id === PLAYER_ID);
    if (!player || player.epoch >= 4) return false;
    return this.canAfford(EPOCH_COSTS[(player.epoch + 1) as 2 | 3 | 4]);
  }

  private advanceCost(): string {
    const epoch = this.worldView?.players.find(({ id }) => id === PLAYER_ID)?.epoch ?? 1;
    return epoch >= 4 ? "Final epoch" : compactCost(EPOCH_COSTS[(epoch + 1) as 2 | 3 | 4]);
  }

  private canTrain(cost: Partial<Record<ResourceKind, number>>, minimumEpoch = 1): boolean {
    const player = this.worldView?.players.find(({ id }) => id === PLAYER_ID);
    return Boolean(
      player && player.population < player.populationCap && this.canAfford(cost, minimumEpoch),
    );
  }
}
