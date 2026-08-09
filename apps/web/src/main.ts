import Phaser from "phaser";
import "./styles.css";
import { AxiarchScene, type ActionRequest, type ContextOrderRequest } from "./game/AxiarchScene";
import { downloadJson, loadLastSave, storeSave } from "./game/Persistence";
import { SimulationBridge } from "./game/SimulationBridge";
import type {
  EntityView,
  GameAction,
  MatchDefinition,
  PlayerSettings,
  WorldView,
} from "./game/view";
import { loadSettings } from "./settings";
import { GameShell } from "./ui/GameShell";

class AxiarchApplication {
  private readonly shell: GameShell;
  private readonly scene: AxiarchScene;
  private readonly game: Phaser.Game;
  private bridge: SimulationBridge | null = null;
  private world: WorldView | null = null;
  private selected: readonly EntityView[] = [];
  private actions: readonly GameAction[] = [];
  private lastFrame = performance.now();
  private resultShown = false;
  private lastAutosaveTick = 0;
  private autosaveSlot = 0;
  private autosaveRevision = 0;
  private operationGeneration = 0;
  private visibilityResumeBridge: SimulationBridge | null = null;

  constructor(root: HTMLElement) {
    const settings = loadSettings();
    this.shell = new GameShell(root, settings, {
      onStart: (definition) => void this.start(definition),
      onPauseToggle: () => this.togglePause(),
      onSpeedChange: (speed) => this.bridge?.setSpeed(speed),
      onAction: (actionId) => this.scene.performAction(actionId),
      onMinimap: (point) => {
        this.scene.focusWorldPoint(point);
        this.shell.setCameraViewport(this.scene.getCameraViewport());
      },
      onSave: () => void this.save(),
      onLoad: () => void this.load(),
      onExport: () => void this.exportExpedition(),
      onCopySeed: () => void this.copySeed(),
      onRestart: () => void this.restart(),
      onExit: () => void this.exitToTitle(),
      onResultContinue: () => void this.exitToTitle(),
      onResultRematch: () => void this.restart(),
      onSettingsChange: (next) => this.updateSettings(next),
    });
    this.scene = new AxiarchScene(
      {
        onSelectionChanged: (selection, actions) => this.selectionChanged(selection, actions),
        onContextOrder: (request) => this.contextOrder(request),
        onAction: (request) => this.action(request),
        onPauseToggle: () => this.togglePause(),
        onMenu: () => this.openMenu(),
        onCommandHint: (message) => this.shell.setCommandHint(message),
      },
      settings,
    );
    this.game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: this.shell.stage,
      backgroundColor: "#06100c",
      pixelArt: false,
      antialias: true,
      roundPixels: true,
      scene: [this.scene],
      scale: {
        mode: Phaser.Scale.RESIZE,
        autoCenter: Phaser.Scale.CENTER_BOTH,
        width: "100%",
        height: "100%",
      },
      render: {
        antialias: true,
        powerPreference: "high-performance",
      },
      input: {
        mouse: { preventDefaultWheel: true },
        touch: { capture: true },
      },
      fps: { target: 60, min: 30 },
    });
    requestAnimationFrame((time) => this.frame(time));
    document.addEventListener("visibilitychange", () => this.handleVisibilityChange());
    void this.registerServiceWorker();
  }

  private async start(definition: MatchDefinition): Promise<void> {
    const generation = ++this.operationGeneration;
    const previous = this.bridge;
    previous?.setPaused(true);
    this.shell.toast(`Generating deterministic world ${definition.seed}…`, true);
    let bridge: SimulationBridge;
    try {
      bridge = await SimulationBridge.create(definition);
    } catch (error) {
      if (generation === this.operationGeneration) {
        if (previous && document.hidden) {
          this.visibilityResumeBridge = previous;
        } else {
          previous?.setPaused(false);
        }
        this.bridge = previous;
        this.shell.toast(
          error instanceof Error ? `World start failed: ${error.message}` : "World start failed",
          true,
        );
      }
      return;
    }
    if (generation !== this.operationGeneration) {
      bridge.dispose();
      return;
    }
    if (this.visibilityResumeBridge === previous) this.visibilityResumeBridge = null;
    previous?.dispose();
    this.bridge = bridge;
    this.world = bridge.getWorldView();
    this.selected = [];
    this.actions = [];
    this.resultShown = false;
    this.lastAutosaveTick = 0;
    this.scene.resetWorld();
    this.scene.setWorld(this.world);
    this.shell.showMatch();
    this.shell.update(this.world, this.selected, this.scene.getActions());
    this.shell.setCameraViewport(this.scene.getCameraViewport());
    this.honorCurrentVisibility(bridge);
    this.shell.toast(
      `World ${definition.seed} established · ${definition.doctrine} rival doctrine`,
      true,
    );
  }

  private frame(time: number): void {
    const elapsed = Math.min(250, time - this.lastFrame);
    this.lastFrame = time;
    const bridge = this.bridge;
    if (bridge?.advance(elapsed)) {
      this.world = bridge.getWorldView();
      this.scene.setWorld(this.world);
      this.selected = this.scene.getSelection();
      this.actions = this.scene.getActions();
      this.shell.update(this.world, this.selected, this.actions);
      this.shell.setCameraViewport(this.scene.getCameraViewport());
      if (!bridge.ended && this.world.tick - this.lastAutosaveTick >= 1_200) {
        this.lastAutosaveTick = this.world.tick;
        void this.autosave();
      }
      if (bridge.ended && !this.resultShown) {
        this.resultShown = true;
        bridge.setPaused(true);
        this.shell.showResult(bridge.resultSummary());
      }
    }
    requestAnimationFrame((nextTime) => this.frame(nextTime));
  }

  private selectionChanged(selection: readonly EntityView[], actions: readonly GameAction[]): void {
    this.selected = selection;
    this.actions = actions;
    if (this.world) this.shell.update(this.world, selection, actions);
    if (this.world) this.shell.setCameraViewport(this.scene.getCameraViewport());
  }

  private async contextOrder(request: ContextOrderRequest): Promise<void> {
    const bridge = this.bridge;
    if (!bridge) return;
    try {
      const response = await bridge.issueContextOrder(request);
      if (bridge === this.bridge && response !== "Order received") this.shell.toast(response, true);
    } catch (error) {
      if (bridge === this.bridge)
        this.shell.toast(error instanceof Error ? error.message : "Command transport failed", true);
    }
  }

  private async action(request: ActionRequest): Promise<void> {
    const bridge = this.bridge;
    if (!bridge) return;
    try {
      const response = await bridge.issueAction(request);
      if (bridge !== this.bridge) return;
      if (response === "Order received") {
        const label = request.actionId.replace(/-/g, " ");
        this.shell.toast(`${label.charAt(0).toUpperCase()}${label.slice(1)} ordered`);
      } else {
        this.shell.toast(response, true);
      }
    } catch (error) {
      if (bridge === this.bridge)
        this.shell.toast(error instanceof Error ? error.message : "Command transport failed", true);
    }
  }

  private togglePause(): void {
    const bridge = this.bridge;
    if (!bridge) return;
    bridge.setPaused(!bridge.isPaused);
    this.shell.setPaused(bridge.isPaused);
  }

  private openMenu(): void {
    const bridge = this.bridge;
    if (!bridge) return;
    if (!bridge.isPaused) {
      bridge.setPaused(true);
      this.shell.setPaused(true);
    }
    this.shell.toggleMenu();
  }

  private async save(): Promise<void> {
    const bridge = this.bridge;
    const world = this.world;
    if (!bridge || !world) return;
    try {
      const capture = await bridge.captureSave();
      if (bridge !== this.bridge) return;
      await storeSave({
        seed: capture.snapshot.seed,
        tick: capture.snapshot.tick,
        stateHash: capture.snapshot.stateHash,
        definition: bridge.currentDefinition,
        save: capture.save,
      });
      this.shell.toast(
        `Saved world ${capture.snapshot.seed} at ${Math.floor(capture.snapshot.tick / 20)}s`,
        true,
      );
    } catch (error) {
      this.shell.toast(
        error instanceof Error ? `Save failed: ${error.message}` : "Save failed",
        true,
      );
    }
  }

  private async load(): Promise<void> {
    const generation = ++this.operationGeneration;
    try {
      const record = await loadLastSave();
      if (generation !== this.operationGeneration) return;
      if (!record) {
        this.shell.toast("No local expedition has been saved", true);
        return;
      }
      const fallback: MatchDefinition = record.definition ??
        this.bridge?.currentDefinition ?? {
          seed: record.seed,
          doctrine: "adaptive",
          mapSize: "standard",
          lawClarity: "standard",
        };
      const restored = await SimulationBridge.fromSave(record.save, {
        ...fallback,
        seed: record.seed,
      });
      if (generation !== this.operationGeneration) {
        restored.dispose();
        return;
      }
      if (this.visibilityResumeBridge === this.bridge) this.visibilityResumeBridge = null;
      this.bridge?.dispose();
      this.bridge = restored;
      this.world = restored.getWorldView();
      this.selected = [];
      this.actions = [];
      this.resultShown = false;
      this.lastAutosaveTick = this.world.tick;
      this.scene.resetWorld();
      this.scene.setWorld(this.world);
      this.shell.showMatch();
      this.shell.update(this.world, [], this.scene.getActions());
      this.shell.setCameraViewport(this.scene.getCameraViewport());
      this.honorCurrentVisibility(restored);
      this.shell.toast(`Restored world ${record.seed}`, true);
    } catch (error) {
      this.shell.toast(
        error instanceof Error ? `Load failed: ${error.message}` : "Load failed",
        true,
      );
    }
  }

  private async exportExpedition(): Promise<void> {
    const bridge = this.bridge;
    const world = this.world;
    if (!bridge || !world) return;
    try {
      const replay = await bridge.replay();
      if (bridge !== this.bridge) return;
      downloadJson(`axiarch-${world.seed}-tick-${world.tick}.replay.json`, replay);
      this.shell.toast("Deterministic replay exported", true);
    } catch (error) {
      if (bridge === this.bridge)
        this.shell.toast(
          error instanceof Error ? `Export failed: ${error.message}` : "Export failed",
          true,
        );
    }
  }

  private async autosave(): Promise<void> {
    const bridge = this.bridge;
    const world = this.world;
    if (!bridge || !world) return;
    const slot = `autosave-${this.autosaveSlot}`;
    this.autosaveSlot = (this.autosaveSlot + 1) % 3;
    const revision = ++this.autosaveRevision;
    try {
      const capture = await bridge.captureSave();
      if (bridge !== this.bridge || revision !== this.autosaveRevision) return;
      await storeSave(
        {
          seed: capture.snapshot.seed,
          tick: capture.snapshot.tick,
          stateHash: capture.snapshot.stateHash,
          definition: bridge.currentDefinition,
          save: capture.save,
        },
        slot,
      );
    } catch {
      // Manual saving remains available if browser storage rejects an autosave.
    }
  }

  private async copySeed(): Promise<void> {
    const seed = this.world?.seed;
    if (seed === undefined) return;
    try {
      await navigator.clipboard.writeText(String(seed));
      this.shell.toast(`World seed ${seed} copied`, true);
    } catch {
      this.shell.toast(`World seed: ${seed}`, true);
    }
  }

  private async restart(): Promise<void> {
    const definition = this.bridge?.currentDefinition;
    if (definition) await this.start(definition);
  }

  private async exitToTitle(): Promise<void> {
    const bridge = this.bridge;
    const world = this.world;
    ++this.operationGeneration;
    bridge?.setPaused(true);
    this.bridge = null;
    if (this.visibilityResumeBridge === bridge) this.visibilityResumeBridge = null;
    this.world = null;
    this.scene.clearSelection();
    this.shell.showTitle();
    if (bridge && world) {
      try {
        const capture = await bridge.captureSave();
        await storeSave({
          seed: capture.snapshot.seed,
          tick: capture.snapshot.tick,
          stateHash: capture.snapshot.stateHash,
          definition: bridge.currentDefinition,
          save: capture.save,
        });
      } catch {
        // The rotating autosaves remain available if final persistence is denied.
      } finally {
        bridge.dispose();
      }
    }
  }

  private updateSettings(settings: PlayerSettings): void {
    this.scene.setSettings(settings);
  }

  private handleVisibilityChange(): void {
    const bridge = this.bridge;
    if (document.hidden) {
      if (bridge && !bridge.isPaused) {
        this.visibilityResumeBridge = bridge;
        bridge.setPaused(true);
        this.shell.setPaused(true);
      }
      return;
    }
    if (bridge && this.visibilityResumeBridge === bridge) {
      this.visibilityResumeBridge = null;
      bridge.setPaused(false);
      this.shell.setPaused(false);
    }
  }

  private honorCurrentVisibility(bridge: SimulationBridge): void {
    if (!document.hidden) return;
    this.visibilityResumeBridge = bridge;
    bridge.setPaused(true);
    this.shell.setPaused(true);
  }

  private async registerServiceWorker(): Promise<void> {
    if (!("serviceWorker" in navigator) || import.meta.env.DEV) return;
    try {
      await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, {
        scope: import.meta.env.BASE_URL,
      });
    } catch {
      // Offline installation is optional; game startup must never depend on it.
    }
  }
}

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("Axiarch application root was not found");

new AxiarchApplication(root);
