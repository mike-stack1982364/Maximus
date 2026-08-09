import { applySettings, saveSettings } from "../settings";
import { unitRoleCard } from "../game/roleGuide";
import { actionRenderSignature } from "../game/uiSignatures";
import { minimapOwnerShape } from "../game/visualLanguage";
import {
  EMPTY_RESOURCES,
  EPOCH_NAMES,
  type EntityView,
  type GameAction,
  type MatchDefinition,
  type MatchResultSummary,
  type MapViewport,
  type PlayerSettings,
  type ResourceKind,
  type WorldPoint,
  type WorldView,
} from "../game/view";

interface GameShellCallbacks {
  readonly onStart: (definition: MatchDefinition) => void;
  readonly onPauseToggle: () => void;
  readonly onSpeedChange: (speed: number) => void;
  readonly onAction: (actionId: string) => void;
  readonly onMinimap: (point: WorldPoint) => void;
  readonly onSave: () => void;
  readonly onLoad: () => void;
  readonly onExport: () => void;
  readonly onCopySeed: () => void;
  readonly onRestart: () => void;
  readonly onExit: () => void;
  readonly onResultContinue: () => void;
  readonly onResultRematch: () => void;
  readonly onSettingsChange: (settings: PlayerSettings) => void;
}

type ModalKind = "settings" | "menu" | "controls" | null;

function requiredElement<T extends Element>(parent: ParentNode, selector: string): T {
  const value = parent.querySelector<T>(selector);
  if (!value) throw new Error(`Missing UI element: ${selector}`);
  return value;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "'": "&#39;",
      '"': "&quot;",
    };
    return entities[character] ?? character;
  });
}

function formatNumber(value: number): string {
  return Math.max(0, Math.floor(value)).toLocaleString("en-US");
}

function formatClock(tick: number): string {
  const seconds = Math.floor(tick / 20);
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function titleCase(value: string): string {
  return value.replace(/[_-]/g, " ").replace(/\b\w/g, (character) => character.toUpperCase());
}

function entityTypeName(value: string): string {
  return value === "beacon" ? "Horizon Beacon" : titleCase(value);
}

export class GameShell {
  readonly stage: HTMLElement;

  private readonly titleScreen: HTMLElement;
  private readonly hud: HTMLElement;
  private readonly resultScreen: HTMLElement;
  private readonly modalLayer: HTMLElement;
  private readonly liveRegion: HTMLElement;
  private readonly resourceValues: Readonly<Record<ResourceKind | "population", HTMLElement>>;
  private readonly actionGrid: HTMLElement;
  private readonly atlasList: HTMLElement;
  private readonly objectiveList: HTMLElement;
  private readonly eventFeed: HTMLElement;
  private readonly minimap: HTMLCanvasElement;
  private readonly minimapContext: CanvasRenderingContext2D;
  private readonly selectionTitle: HTMLElement;
  private readonly selectionDescription: HTMLElement;
  private readonly selectionPortrait: HTMLElement;
  private readonly selectionHealth: HTMLElement;
  private readonly selectionCount: HTMLElement;
  private readonly contextGrid: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly epoch: HTMLElement;
  private readonly weather: HTMLElement;
  private readonly pauseButton: HTMLButtonElement;
  private readonly pauseBanner: HTMLElement;
  private readonly tutorial: HTMLElement;
  private settings: PlayerSettings;
  private currentWorld: WorldView | null = null;
  private cameraViewport: MapViewport | null = null;
  private modal: ModalKind = null;
  private readonly atlasConfidence = new Map<string, string>();
  private lastObjectiveSignature = "";
  private toastTimer = 0;

  constructor(
    private readonly root: HTMLElement,
    settings: PlayerSettings,
    private readonly callbacks: GameShellCallbacks,
  ) {
    this.settings = settings;
    this.root.innerHTML = this.markup();
    this.root.className = "app-shell";
    applySettings(this.root, settings);

    this.stage = requiredElement(this.root, "#game-stage");
    this.titleScreen = requiredElement(this.root, "#title-screen");
    this.hud = requiredElement(this.root, "#hud");
    this.resultScreen = requiredElement(this.root, "#result-screen");
    this.modalLayer = requiredElement(this.root, "#modal-layer");
    this.liveRegion = requiredElement(this.root, "#live-region");
    this.actionGrid = requiredElement(this.root, "#action-grid");
    this.atlasList = requiredElement(this.root, "#atlas-list");
    this.objectiveList = requiredElement(this.root, "#objective-list");
    this.eventFeed = requiredElement(this.root, "#event-feed");
    this.selectionTitle = requiredElement(this.root, "#selection-title");
    this.selectionDescription = requiredElement(this.root, "#selection-description");
    this.selectionPortrait = requiredElement(this.root, "#selection-portrait");
    this.selectionHealth = requiredElement(this.root, "#selection-health");
    this.selectionCount = requiredElement(this.root, "#selection-count");
    this.contextGrid = requiredElement(this.root, "#context-grid");
    this.clock = requiredElement(this.root, "#match-clock");
    this.epoch = requiredElement(this.root, "#epoch-badge");
    this.weather = requiredElement(this.root, "#weather-badge");
    this.pauseButton = requiredElement(this.root, "#pause-button");
    this.pauseBanner = requiredElement(this.root, "#pause-banner");
    this.tutorial = requiredElement(this.root, "#tutorial-card");
    this.minimap = requiredElement<HTMLCanvasElement>(this.root, "#minimap");
    const minimapContext = this.minimap.getContext("2d", { alpha: false });
    if (!minimapContext) throw new Error("Canvas 2D is required for the minimap");
    this.minimapContext = minimapContext;
    this.resourceValues = {
      provisions: requiredElement(this.root, '[data-resource-value="provisions"]'),
      timber: requiredElement(this.root, '[data-resource-value="timber"]'),
      ore: requiredElement(this.root, '[data-resource-value="ore"]'),
      insight: requiredElement(this.root, '[data-resource-value="insight"]'),
      population: requiredElement(this.root, '[data-resource-value="population"]'),
    };

    this.bindEvents();
    this.showTitle();
  }

  showTitle(): void {
    this.titleScreen.classList.remove("hidden");
    this.hud.classList.add("hidden");
    this.resultScreen.classList.add("hidden");
    this.closeModal();
  }

  showMatch(): void {
    this.titleScreen.classList.add("hidden");
    this.hud.classList.remove("hidden");
    this.resultScreen.classList.add("hidden");
    this.atlasConfidence.clear();
    this.lastObjectiveSignature = "";
    requiredElement<HTMLSelectElement>(this.root, "#speed-select").value = "1";
    this.closeModal();
    this.setPaused(false);
  }

  showResult(result: MatchResultSummary): void {
    this.hud.classList.add("hidden");
    this.resultScreen.classList.remove("hidden");
    this.closeModal();
    const title = requiredElement(this.resultScreen, "#result-title");
    title.textContent = result.title;
    requiredElement(this.resultScreen, "#result-reason").textContent = result.reason;
    requiredElement(this.resultScreen, "#result-duration").textContent = formatClock(
      result.durationTicks,
    );
    requiredElement(this.resultScreen, "#result-created").textContent = formatNumber(
      result.entitiesCreated,
    );
    requiredElement(this.resultScreen, "#result-laws").textContent = formatNumber(
      result.lawsVerified,
    );
    requiredElement(this.resultScreen, "#result-resources").textContent = formatNumber(
      result.resourcesGathered,
    );
    requiredElement(this.resultScreen, "#result-sigil").textContent =
      result.outcome === "victory" ? "◇" : result.outcome === "draw" ? "◌" : "△";
    this.announce(`${result.title}. ${result.reason}`);
  }

  update(world: WorldView, selected: readonly EntityView[], actions: readonly GameAction[]): void {
    this.currentWorld = world;
    const player = world.players.find(({ id }) => id === 1) ?? world.players[0];
    const resources = player?.resources ?? EMPTY_RESOURCES;
    this.resourceValues.provisions.textContent = formatNumber(resources.provisions);
    this.resourceValues.timber.textContent = formatNumber(resources.timber);
    this.resourceValues.ore.textContent = formatNumber(resources.ore);
    this.resourceValues.insight.textContent = formatNumber(resources.insight);
    this.resourceValues.population.textContent = `${player?.population ?? 0}/${player?.populationCap ?? 0}`;
    this.clock.textContent = formatClock(world.tick);
    this.epoch.textContent =
      EPOCH_NAMES[Math.max(0, Math.min(EPOCH_NAMES.length - 1, (player?.epoch ?? 1) - 1))] ??
      EPOCH_NAMES[0];
    this.weather.textContent = world.weather.replace(" forecast", "");
    this.weather.title = `Current conditions and forecast: ${world.weather}`;
    this.renderSelection(selected);
    this.renderActions(actions);
    this.renderAtlas(world);
    this.renderObjectives(world);
    this.renderMinimap(world);
    this.updateTutorial(world, selected);
  }

  setPaused(paused: boolean): void {
    this.pauseButton.setAttribute("aria-pressed", String(paused));
    this.pauseButton.textContent = paused ? "▶" : "Ⅱ";
    this.pauseButton.title = paused ? "Resume (Space)" : "Pause (Space)";
    this.pauseBanner.classList.toggle("hidden", !paused);
  }

  setCommandHint(message: string | null): void {
    const hint = requiredElement(this.root, "#command-hint");
    hint.textContent = message ?? "";
    hint.classList.toggle("hidden", !message);
  }

  setCameraViewport(viewport: MapViewport): void {
    this.cameraViewport = viewport;
    if (this.currentWorld) this.renderMinimap(this.currentWorld);
  }

  toast(message: string, important = false): void {
    const item = document.createElement("div");
    item.className = "event-toast";
    item.textContent = message;
    this.eventFeed.prepend(item);
    while (this.eventFeed.childElementCount > 4) this.eventFeed.lastElementChild?.remove();
    window.setTimeout(() => item.remove(), 7_000);
    if (important) this.announce(message);
  }

  announce(message: string): void {
    this.liveRegion.textContent = "";
    window.setTimeout(() => {
      this.liveRegion.textContent = message;
    }, 30);
  }

  toggleMenu(): void {
    if (this.modal === "menu") this.closeModal();
    else this.openModal("menu");
  }

  private bindEvents(): void {
    requiredElement<HTMLButtonElement>(this.root, "#random-seed").addEventListener("click", () => {
      const seed = requiredElement<HTMLInputElement>(this.root, "#seed");
      seed.value = String(
        100_000 + Math.floor(crypto.getRandomValues(new Uint32Array(1))[0]! % 899_999),
      );
    });
    requiredElement<HTMLFormElement>(this.root, "#new-match-form").addEventListener(
      "submit",
      (event) => {
        event.preventDefault();
        const seedValue = Number(requiredElement<HTMLInputElement>(this.root, "#seed").value);
        const doctrine = requiredElement<HTMLSelectElement>(this.root, "#doctrine")
          .value as MatchDefinition["doctrine"];
        const mapSize = requiredElement<HTMLSelectElement>(this.root, "#map-size")
          .value as MatchDefinition["mapSize"];
        const lawClarity = requiredElement<HTMLSelectElement>(this.root, "#law-clarity")
          .value as MatchDefinition["lawClarity"];
        this.callbacks.onStart({
          seed: Number.isFinite(seedValue) ? Math.floor(seedValue) : 184211,
          doctrine,
          mapSize,
          lawClarity,
        });
      },
    );
    requiredElement(this.root, "#title-settings").addEventListener("click", () =>
      this.openModal("settings"),
    );
    requiredElement(this.root, "#title-controls").addEventListener("click", () =>
      this.openModal("controls"),
    );
    requiredElement(this.root, "#title-continue").addEventListener("click", this.callbacks.onLoad);
    this.pauseButton.addEventListener("click", this.callbacks.onPauseToggle);
    requiredElement(this.root, "#menu-button").addEventListener("click", () => this.toggleMenu());
    requiredElement<HTMLSelectElement>(this.root, "#speed-select").addEventListener(
      "change",
      (event) => {
        this.callbacks.onSpeedChange(Number((event.currentTarget as HTMLSelectElement).value));
      },
    );
    this.actionGrid.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-action]");
      if (button && !button.disabled) this.callbacks.onAction(button.dataset.action ?? "");
    });
    this.minimap.addEventListener("pointerdown", (event) => {
      const world = this.currentWorld;
      if (!world) return;
      const bounds = this.minimap.getBoundingClientRect();
      this.callbacks.onMinimap({
        x: ((event.clientX - bounds.left) / bounds.width) * world.width,
        y: ((event.clientY - bounds.top) / bounds.height) * world.height,
      });
    });
    requiredElement(this.root, "#tutorial-dismiss").addEventListener("click", () => {
      this.tutorial.classList.add("hidden");
      this.settings = { ...this.settings, tutorial: false };
      saveSettings(this.settings);
      this.callbacks.onSettingsChange(this.settings);
    });
    requiredElement(this.root, "#result-rematch").addEventListener(
      "click",
      this.callbacks.onResultRematch,
    );
    requiredElement(this.root, "#result-continue").addEventListener(
      "click",
      this.callbacks.onResultContinue,
    );
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !this.titleScreen.classList.contains("hidden"))
        this.closeModal();
    });
  }

  private openModal(kind: Exclude<ModalKind, null>): void {
    this.modal = kind;
    this.modalLayer.classList.remove("hidden");
    this.modalLayer.innerHTML =
      kind === "settings"
        ? this.settingsMarkup()
        : kind === "controls"
          ? this.controlsMarkup()
          : this.menuMarkup();
    const close = requiredElement<HTMLButtonElement>(this.modalLayer, "[data-modal-close]");
    close.addEventListener("click", () => this.closeModal());
    this.modalLayer.addEventListener(
      "pointerdown",
      (event) => {
        if (event.target === this.modalLayer) this.closeModal();
      },
      { once: true },
    );
    if (kind === "settings") this.bindSettingsModal();
    if (kind === "menu") this.bindMenuModal();
    window.setTimeout(() => close.focus(), 0);
  }

  private closeModal(): void {
    this.modal = null;
    this.modalLayer.classList.add("hidden");
    this.modalLayer.innerHTML = "";
  }

  private bindSettingsModal(): void {
    const form = requiredElement<HTMLFormElement>(this.modalLayer, "#settings-form");
    form.addEventListener("input", () => {
      const data = new FormData(form);
      this.settings = {
        uiScale: Number(data.get("uiScale") ?? 1),
        highContrast: data.has("highContrast"),
        reducedMotion: data.has("reducedMotion"),
        edgeScroll: data.has("edgeScroll"),
        tutorial: data.has("tutorial"),
        screenShake: data.has("screenShake"),
        colorAssist: data.has("colorAssist"),
      };
      applySettings(this.root, this.settings);
      saveSettings(this.settings);
      this.callbacks.onSettingsChange(this.settings);
    });
  }

  private bindMenuModal(): void {
    const actions: Readonly<Record<string, () => void>> = {
      resume: () => {
        this.callbacks.onPauseToggle();
        this.closeModal();
      },
      save: this.callbacks.onSave,
      load: this.callbacks.onLoad,
      export: this.callbacks.onExport,
      copySeed: this.callbacks.onCopySeed,
      restart: this.callbacks.onRestart,
      settings: () => this.openModal("settings"),
      controls: () => this.openModal("controls"),
      exit: this.callbacks.onExit,
    };
    this.modalLayer.querySelectorAll<HTMLButtonElement>("[data-menu-action]").forEach((button) => {
      button.addEventListener("click", () => actions[button.dataset.menuAction ?? ""]?.());
    });
  }

  private renderSelection(selected: readonly EntityView[]): void {
    if (selected.length === 0) {
      this.selectionTitle.textContent = "No selection";
      this.selectionDescription.textContent =
        "Drag a frame or click a unit. Right-click the world to issue a contextual order.";
      this.selectionPortrait.textContent = "◇";
      this.selectionHealth.style.width = "0%";
      this.selectionCount.textContent = "World awaiting command";
      this.contextGrid.innerHTML =
        "<span>Terrain</span><strong>Hover to inspect</strong><span>Order</span><strong>None</strong>";
      return;
    }
    const lead = selected[0]!;
    const role = selected.length === 1 && lead.kind === "unit" ? unitRoleCard(lead.type) : null;
    const sameType = selected.every(({ type }) => type === lead.type);
    const averageHealth =
      selected.reduce((sum, entity) => sum + entity.hp / Math.max(1, entity.maxHp), 0) /
      selected.length;
    this.selectionTitle.textContent = sameType
      ? (role?.name ?? entityTypeName(lead.type))
      : "Mixed Company";
    this.selectionDescription.textContent =
      selected.length === 1
        ? (role?.summary ??
          `${titleCase(lead.kind)} · ${titleCase(lead.order)} · Allegiance ${lead.ownerId ?? "neutral"}`)
        : `${selected.length} entities · ${new Set(selected.map(({ type }) => type)).size} roles`;
    this.selectionPortrait.textContent =
      lead.kind === "building" ? "▰" : lead.kind === "resource" ? "◆" : "▲";
    this.selectionHealth.style.width = `${Math.round(averageHealth * 100)}%`;
    this.selectionCount.textContent =
      selected.length === 1 ? `Entity ${lead.id}` : `${selected.length} selected`;
    const contextRows = [
      "<span>Health</span>",
      `<strong>${Math.round(averageHealth * 100)}%</strong>`,
      "<span>Order</span>",
      `<strong>${escapeHtml(titleCase(lead.order))}</strong>`,
      "<span>Formation</span>",
      `<strong>${escapeHtml(titleCase(lead.formation ?? "individual"))}</strong>`,
    ];
    if (role) {
      contextRows.push(
        "<span>Base stats</span>",
        `<strong>A ${role.attack} · D ${role.armor} · R ${role.range} · S ${role.speed}</strong>`,
        "<span>Strong into</span>",
        `<strong title="Favorable damage multipliers">${escapeHtml(role.favorable)}</strong>`,
        "<span>Threatened by</span>",
        `<strong title="Enemy damage multipliers">${escapeHtml(role.vulnerable)}</strong>`,
      );
    }
    this.contextGrid.innerHTML = contextRows.join("");
  }

  private renderActions(actions: readonly GameAction[]): void {
    const signature = actionRenderSignature(actions);
    if (this.actionGrid.dataset.signature === signature) return;
    this.actionGrid.dataset.signature = signature;
    this.actionGrid.innerHTML = actions
      .map(
        (action) => `
      <button class="action-button" type="button" data-action="${escapeHtml(action.id)}" ${action.enabled ? "" : "disabled"} aria-label="${escapeHtml(action.label)}">
        <span class="glyph" aria-hidden="true">${escapeHtml(action.glyph)}</span>
        <span class="name">${escapeHtml(action.label)}</span>
        ${action.shortcut ? `<kbd>${escapeHtml(action.shortcut)}</kbd>` : ""}
        ${action.cost ? `<span class="cost-line">${escapeHtml(action.cost)}</span>` : ""}
      </button>`,
      )
      .join("");
  }

  private renderAtlas(world: WorldView): void {
    for (const entry of world.atlas) {
      const previous = this.atlasConfidence.get(entry.id);
      if (previous !== undefined && previous !== entry.confidence) {
        this.toast(`Atlas ${entry.confidence}: ${entry.title}`, entry.confidence === "verified");
      }
      this.atlasConfidence.set(entry.id, entry.confidence);
    }
    this.atlasList.innerHTML =
      world.atlas.length === 0
        ? '<li class="atlas-item"><strong>Unwritten relations</strong><p>Explore terrain and observe the same interaction more than once. The Atlas records evidence automatically.</p></li>'
        : world.atlas
            .slice(-5)
            .reverse()
            .map(
              (entry) => `
        <li class="atlas-item" data-confidence="${entry.confidence}">
          <span class="confidence">${escapeHtml(entry.confidence)}</span>
          <strong>${escapeHtml(entry.title)}</strong>
          <p>${escapeHtml(entry.description)}</p>
          <div class="progress-track" aria-label="${entry.evidence} of ${entry.evidenceNeeded} evidence"><span style="width:${Math.min(100, (entry.evidence / Math.max(1, entry.evidenceNeeded)) * 100)}%"></span></div>
        </li>`,
            )
            .join("");
  }

  private renderObjectives(world: WorldView): void {
    const signature = world.objectives
      .map(
        ({ id, title, description, progress, complete }) =>
          `${id}:${title}:${description}:${progress}:${complete}`,
      )
      .join("|");
    if (signature === this.lastObjectiveSignature) return;
    this.lastObjectiveSignature = signature;
    this.objectiveList.innerHTML = world.objectives
      .map(
        (objective) => `
      <li class="objective-item" data-state="${objective.complete ? "complete" : "active"}">
        <strong>${objective.complete ? "✓ " : ""}${escapeHtml(objective.title)}</strong>
        <p>${escapeHtml(objective.description)}</p>
        <div class="progress-track"><span style="width:${Math.min(100, Math.max(0, objective.progress * 100))}%"></span></div>
      </li>`,
      )
      .join("");
  }

  private renderMinimap(world: WorldView): void {
    const context = this.minimapContext;
    const width = this.minimap.width;
    const height = this.minimap.height;
    context.fillStyle = "#07110d";
    context.fillRect(0, 0, width, height);
    const scaleX = width / Math.max(1, world.width);
    const scaleY = height / Math.max(1, world.height);
    for (const cell of world.terrain) {
      if (!cell.explored) continue;
      context.fillStyle = cell.visible ? this.terrainColor(cell.type) : "#1a2820";
      context.fillRect(
        Math.floor(cell.x * scaleX),
        Math.floor(cell.y * scaleY),
        Math.ceil(scaleX),
        Math.ceil(scaleY),
      );
    }
    for (const entity of world.entities) {
      if (!entity.visible && !entity.explored) continue;
      context.fillStyle =
        entity.ownerId === 1 ? "#f0d48c" : entity.ownerId === 2 ? "#dc6d58" : "#88aa93";
      const size = entity.kind === "building" ? 4 : 2;
      const x = entity.position.x * scaleX;
      const y = entity.position.y * scaleY;
      const shape = minimapOwnerShape(entity.ownerId, 1, this.settings.colorAssist);
      if (shape === "circle") {
        context.beginPath();
        context.arc(x, y, size / 2, 0, Math.PI * 2);
        context.fill();
      } else if (shape === "triangle") {
        context.beginPath();
        context.moveTo(x, y - size * 0.7);
        context.lineTo(x + size * 0.7, y + size * 0.6);
        context.lineTo(x - size * 0.7, y + size * 0.6);
        context.closePath();
        context.fill();
      } else {
        context.fillRect(x - size / 2, y - size / 2, size, size);
      }
    }
    for (const objective of world.objectives) {
      if (!objective.position) continue;
      const x = objective.position.x * scaleX;
      const y = objective.position.y * scaleY;
      context.fillStyle = objective.complete ? "#79d49b" : "#83d0cb";
      context.beginPath();
      context.moveTo(x, y - 4);
      context.lineTo(x + 4, y);
      context.lineTo(x, y + 4);
      context.lineTo(x - 4, y);
      context.closePath();
      context.fill();
    }
    this.drawCameraViewport(world);
  }

  private drawCameraViewport(world: WorldView): void {
    const viewport = this.cameraViewport;
    if (!viewport) return;
    const context = this.minimapContext;
    const scaleX = this.minimap.width / Math.max(1, world.width);
    const scaleY = this.minimap.height / Math.max(1, world.height);
    context.strokeStyle = "rgba(255, 226, 153, 0.9)";
    context.lineWidth = 2;
    context.strokeRect(
      viewport.x * scaleX,
      viewport.y * scaleY,
      viewport.width * scaleX,
      viewport.height * scaleY,
    );
  }

  private terrainColor(type: string): string {
    const lower = type.toLowerCase();
    if (lower.includes("water")) return "#214d54";
    if (lower.includes("forest")) return "#31593d";
    if (lower.includes("rock") || lower.includes("ridge")) return "#625f55";
    if (lower.includes("wet") || lower.includes("marsh")) return "#3e6658";
    if (lower.includes("sand")) return "#8d7951";
    return "#526b45";
  }

  private updateTutorial(world: WorldView, selected: readonly EntityView[]): void {
    if (!this.settings.tutorial) {
      this.tutorial.classList.add("hidden");
      return;
    }
    const player = world.players.find(({ id }) => id === 1);
    const buildings = world.entities.filter(
      ({ kind, ownerId }) => kind === "building" && ownerId === 1,
    );
    const hasDwelling = buildings.some(({ type }) => type === "dwelling");
    const hasProduction = buildings.some(({ type }) =>
      ["barracks", "range", "stable", "workshop"].includes(type),
    );
    const copy: readonly [string, string] | null =
      world.tick < 100 && selected.length === 0
        ? [
            "Begin with attention",
            "Click a worker or drag a frame around several. The world continues while you decide.",
          ]
        : world.tick < 500 && selected.length > 0
          ? [
              "Read the ground",
              "Right-click a resource to gather, open ground to move, or a rival to attack. Context determines the order.",
            ]
          : !hasDwelling
            ? [
                "Make room to grow",
                "Select a worker, choose Dwelling, then place it on open ground. Housing raises your population limit.",
              ]
            : !hasProduction
              ? [
                  "Open a military line",
                  "Use a worker to place a Barracks or Range. Select it to compare exact unit costs and counters.",
                ]
              : (player?.population ?? 0) < 8
                ? [
                    "Keep production moving",
                    "Select the Citadel or a military building and queue units. Scouts reveal; combined roles survive counters.",
                  ]
                : player?.epoch === 1
                  ? [
                      "Prepare the Guild advance",
                      "Select the Citadel. The Advance control shows the exact four-resource cost; expand gathering to cover the bottleneck.",
                    ]
                  : world.atlas.length === 0
                    ? [
                        "Make the unknown visible",
                        "Send a scout beyond the remembered frontier. Repeated world interactions become evidence in your Atlas.",
                      ]
                    : world.tick < 8_000
                      ? [
                          "Choose how this world ends",
                          "Break the rival Citadel, hold two nexuses, or reach Horizon and defend a Beacon. The objective panel tracks all three routes.",
                        ]
                      : null;
    this.tutorial.classList.toggle("hidden", !copy);
    if (copy) {
      requiredElement(this.tutorial, "#tutorial-title").textContent = copy[0]!;
      requiredElement(this.tutorial, "#tutorial-copy").textContent = copy[1]!;
    }
  }

  private markup(): string {
    return `
      <main aria-label="Axiarch game">
        <div id="game-stage" class="game-stage" aria-label="Interactive strategy map"></div>
        <div class="ui-layer">
          <section id="title-screen" class="screen" aria-labelledby="game-title">
            <div class="title-layout">
              <header class="title-copy">
                <div class="brand-mark" aria-hidden="true">A</div>
                <p class="eyebrow">A deterministic causal-world strategy game</p>
                <h1 id="game-title">Axiarch <span>Empires of the Unwritten</span></h1>
                <p class="manifesto">The map is the problem. Your actions are the reasoning. The empire you leave behind is the answer.</p>
              </header>
              <form id="new-match-form" class="launch-panel">
                <p class="eyebrow">New expedition</p>
                <h2>Enter an unwritten world</h2>
                <div class="field">
                  <label for="seed">World seed</label>
                  <div class="seed-field"><input id="seed" name="seed" inputmode="numeric" value="184211" required /><button id="random-seed" class="button" type="button" title="Random seed">↻</button></div>
                </div>
                <div class="field"><label for="doctrine">Rival doctrine · all fair and fog-bound</label><select id="doctrine"><option value="adaptive" selected>Adaptive · revises composition</option><option value="raider">Raider · early mobile pressure</option><option value="fortress">Fortress · defence and attrition</option><option value="investigator">Investigator · pursues causal evidence</option><option value="expansionist">Expansionist · territory and growth</option></select></div>
                <div class="field"><label for="map-size">World scale</label><select id="map-size"><option value="compact">Compact · small battlefield</option><option value="standard" selected>Standard · medium battlefield</option><option value="expansive">Expansive · large battlefield</option></select></div>
                <div class="field"><label for="law-clarity">Causal clues</label><select id="law-clarity"><option value="standard" selected>Standard · families and evidence</option><option value="guided" disabled>Guided · future expedition</option><option value="subtle" disabled>Subtle · future expedition</option></select></div>
                <button class="button primary" type="submit">Found the first seat</button>
                <div class="title-tools"><button id="title-continue" class="button" type="button">Continue saved expedition</button><button id="title-settings" class="button ghost" type="button">Settings</button><button id="title-controls" class="button ghost" type="button">How to play</button></div>
              </form>
            </div>
            <span class="build-stamp">Technical alpha · v0.1 · <a href="./THIRD_PARTY_NOTICES.txt" target="_blank" rel="noopener">Notices</a></span>
          </section>

          <section id="hud" class="hud hidden" aria-label="Match interface">
            <header class="topbar">
              <div class="hud-brand"><strong>Axiarch</strong><span id="epoch-badge" class="epoch-badge">Hearth</span><span id="weather-badge" class="weather-badge">clear</span></div>
              <div class="resource-ribbon" aria-label="Stockpiles">
                ${this.resourceMarkup("provisions", "Provisions")}${this.resourceMarkup("timber", "Timber")}${this.resourceMarkup("ore", "Ore")}${this.resourceMarkup("insight", "Insight")}${this.resourceMarkup("population", "Population")}
              </div>
              <div class="time-controls">
                <button id="pause-button" class="icon-button" type="button" aria-pressed="false" title="Pause (Space)">Ⅱ</button>
                <span id="match-clock" class="match-clock">00:00</span>
                <label class="sr-only" for="speed-select">Simulation speed</label><select id="speed-select" class="icon-button" title="Simulation speed"><option value="0.5">½×</option><option value="0.75">¾×</option><option value="1" selected>1×</option><option value="1.5">1½×</option></select>
                <button id="menu-button" class="icon-button" type="button" title="Menu (Escape)">☰</button>
              </div>
            </header>

            <aside class="left-stack" aria-label="Strategic information">
              <section class="side-panel"><header class="panel-heading"><h2>Objectives</h2></header><div class="panel-body"><ol id="objective-list" class="objective-list"></ol></div></section>
              <section class="side-panel"><header class="panel-heading"><h2>Atlas evidence</h2><span class="confidence">automatic</span></header><div class="panel-body"><ol id="atlas-list" class="atlas-list"></ol></div></section>
            </aside>
            <aside class="right-stack" aria-label="Map and alerts">
              <section class="minimap-panel"><header class="panel-heading"><h2>Known world</h2></header><div class="minimap-wrap"><canvas id="minimap" width="256" height="256" aria-label="Minimap; click to move camera"></canvas><span class="minimap-compass">N</span></div></section>
            </aside>
            <div id="command-hint" class="command-hint hidden"></div>
            <div id="tutorial-card" class="tutorial-card hidden"><strong id="tutorial-title"></strong><p id="tutorial-copy"></p><button id="tutorial-dismiss" class="icon-button" type="button" aria-label="Dismiss tutorial">×</button></div>
            <div id="pause-banner" class="pause-banner hidden">Paused</div>
            <footer class="command-dock">
              <section class="selection-summary" aria-label="Selection"><div id="selection-portrait" class="portrait">◇</div><div class="selection-meta"><h2 id="selection-title">No selection</h2><p id="selection-description">Select an entity to inspect it.</p><div class="health-bar"><span id="selection-health" style="width:0%"></span></div><span id="selection-count" class="selection-count">World awaiting command</span></div></section>
              <section id="action-grid" class="action-grid" aria-label="Available commands"></section>
              <section class="context-panel" aria-label="Tactical summary"><h3>Known state</h3><div id="context-grid" class="context-grid"></div></section>
            </footer>
          </section>

          <div id="event-feed" class="event-feed global-events" aria-hidden="true"></div>

          <section id="result-screen" class="screen hidden" aria-labelledby="result-title">
            <div class="result-card"><div id="result-sigil" class="result-sigil">◇</div><p class="eyebrow">Expedition complete</p><h2 id="result-title" class="result-title">World interpreted</h2><p id="result-reason" class="subtle"></p><div class="stat-grid"><div class="stat"><strong id="result-duration">00:00</strong><span>Duration</span></div><div class="stat"><strong id="result-created">0</strong><span title="Estimated from snapshots observed since this session or load">Created estimate</span></div><div class="stat"><strong id="result-laws">0</strong><span>Laws verified</span></div><div class="stat"><strong id="result-resources">0</strong><span title="Estimated from positive stockpile changes since this session or load">Gathered estimate</span></div></div><div class="result-actions"><button id="result-continue" class="button ghost" type="button">Return to title</button><button id="result-rematch" class="button primary" type="button">Re-enter this world</button></div></div>
          </section>

          <div id="modal-layer" class="modal-backdrop hidden" role="presentation"></div>
          <div id="live-region" class="sr-only" aria-live="polite" aria-atomic="true"></div>
        </div>
      </main>`;
  }

  private resourceMarkup(kind: string, label: string): string {
    const shortLabel =
      (
        {
          provisions: "Prov",
          timber: "Tim",
          ore: "Ore",
          insight: "Ins",
          population: "Pop",
        } as const
      )[kind as "provisions" | "timber" | "ore" | "insight" | "population"] ?? label;
    return `<div class="resource" data-kind="${kind}"><i aria-hidden="true"></i><span class="sr-only">${label}: </span><strong data-resource-value="${kind}">0</strong><small aria-hidden="true" data-short-label="${shortLabel}">${label}</small></div>`;
  }

  private settingsMarkup(): string {
    const checked = (value: boolean): string => (value ? "checked" : "");
    return `<section class="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title"><header class="modal-header"><h2 id="settings-title">Settings & accessibility</h2><button class="icon-button" data-modal-close type="button" aria-label="Close">×</button></header><form id="settings-form" class="modal-content settings-grid">
      <div class="field"><label for="ui-scale">Interface scale</label><select id="ui-scale" name="uiScale"><option value="0.8" ${this.settings.uiScale === 0.8 ? "selected" : ""}>80%</option><option value="1" ${this.settings.uiScale === 1 ? "selected" : ""}>100%</option><option value="1.25" ${this.settings.uiScale === 1.25 ? "selected" : ""}>125%</option><option value="1.5" ${this.settings.uiScale === 1.5 ? "selected" : ""}>150%</option><option value="2" ${this.settings.uiScale === 2 ? "selected" : ""}>200%</option></select></div>
      <div><div class="toggle-row"><label for="high-contrast">High-contrast interface</label><input id="high-contrast" name="highContrast" type="checkbox" ${checked(this.settings.highContrast)} /></div><div class="toggle-row"><label for="color-assist">Color-vision symbols</label><input id="color-assist" name="colorAssist" type="checkbox" ${checked(this.settings.colorAssist)} /></div><div class="toggle-row"><label for="reduced-motion">Reduced motion</label><input id="reduced-motion" name="reducedMotion" type="checkbox" ${checked(this.settings.reducedMotion)} /></div></div>
      <div><div class="toggle-row"><label for="edge-scroll">Camera edge scrolling</label><input id="edge-scroll" name="edgeScroll" type="checkbox" ${checked(this.settings.edgeScroll)} /></div><div class="toggle-row"><label for="tutorial">Contextual guidance</label><input id="tutorial" name="tutorial" type="checkbox" ${checked(this.settings.tutorial)} /></div><div class="toggle-row"><label for="screen-shake">Impact camera motion</label><input id="screen-shake" name="screenShake" type="checkbox" ${checked(this.settings.screenShake)} /></div></div>
      <p class="subtle">Known causal effects always use shape, text, and pattern as well as color. Gameplay remains commandable while paused.</p>
    </form></section>`;
  }

  private controlsMarkup(): string {
    return `<section class="modal" role="dialog" aria-modal="true" aria-labelledby="controls-title"><header class="modal-header"><h2 id="controls-title">Field controls</h2><button class="icon-button" data-modal-close type="button" aria-label="Close">×</button></header><div class="modal-content"><p class="subtle">Axiarch is an RTS, not a question-and-answer exercise. Discover rules through scouting, construction, logistics, and combat.</p><div class="shortcut-grid"><span>Select / add to selection</span><span><kbd>Click</kbd> / <kbd>Shift</kbd></span><span>Frame select</span><kbd>Drag</kbd><span>Contextual move, gather, attack</span><kbd>Right click</kbd><span>Move camera</span><span><kbd>WASD</kbd> / middle drag</span><span>Zoom</span><kbd>Wheel</kbd><span>Pause / resume</span><kbd>Space</kbd><span>Control groups</span><span><kbd>Ctrl</kbd> + <kbd>1–9</kbd></span><span>Recall group</span><kbd>1–9</kbd><span>Focus command seat</span><kbd>Home</kbd><span>Select idle worker</span><kbd>.</kbd><span>Cancel active placement</span><kbd>Esc</kbd></div></div></section>`;
  }

  private menuMarkup(): string {
    return `<section class="modal" role="dialog" aria-modal="true" aria-labelledby="menu-title"><header class="modal-header"><h2 id="menu-title">Expedition</h2><button class="icon-button" data-modal-close type="button" aria-label="Close">×</button></header><div class="modal-content"><div class="title-tools"><button class="button primary" data-menu-action="resume" type="button">Resume</button><button class="button" data-menu-action="save" type="button">Save locally</button><button class="button" data-menu-action="load" type="button">Load save</button><button class="button" data-menu-action="export" type="button">Export expedition</button><button class="button" data-menu-action="copySeed" type="button">Copy world seed</button><button class="button" data-menu-action="settings" type="button">Settings</button><button class="button" data-menu-action="controls" type="button">Controls</button><button class="button ghost" data-menu-action="restart" type="button">Restart seed</button><button class="button ghost" data-menu-action="exit" type="button">Return to title</button></div></div></section>`;
  }
}
