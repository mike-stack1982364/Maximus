/// <reference lib="webworker" />

import type { PlayerId, WorkerRequest, WorkerResponse } from "@axiarch/protocol";
import { GameSimulation } from "./simulation.js";

const scope = globalThis as unknown as DedicatedWorkerGlobalScope;
let simulation: GameSimulation | undefined;
let perspectivePlayerId: PlayerId | undefined;
let paused = true;
let speed: 0.5 | 0.75 | 1 | 1.5 | 2 | 4 = 1;
let speedQuarterAccumulator = 0;

function respond(message: WorkerResponse): void {
  scope.postMessage(message);
}

function snapshot(omniscient = false, requestId?: number): void {
  if (simulation === undefined) throw new Error("Simulation has not started");
  respond({
    type: "snapshot",
    ...(requestId === undefined ? {} : { requestId }),
    snapshot: simulation.getSnapshot(perspectivePlayerId, omniscient),
  });
}

scope.addEventListener("message", (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  try {
    switch (request.type) {
      case "start":
        simulation = new GameSimulation(request.config);
        perspectivePlayerId = request.perspectivePlayerId;
        paused = false;
        speedQuarterAccumulator = 0;
        respond({
          type: "ready",
          requestId: request.requestId,
          snapshot: simulation.getSnapshot(perspectivePlayerId, false),
        });
        return;
      case "command":
        if (simulation === undefined) throw new Error("Simulation has not started");
        respond({
          type: "commandResult",
          requestId: request.requestId,
          result: simulation.issueCommand(request.playerId, request.intent, request.executeTick),
        });
        return;
      case "advance":
        if (simulation === undefined) throw new Error("Simulation has not started");
        simulation.advance(request.ticks ?? 1);
        snapshot(false, request.requestId);
        return;
      case "pause":
        paused = request.paused;
        return;
      case "speed":
        speed = request.multiplier;
        speedQuarterAccumulator = 0;
        return;
      case "snapshot":
        snapshot(request.omniscient ?? false, request.requestId);
        return;
      case "save":
        if (simulation === undefined) throw new Error("Simulation has not started");
        respond({
          type: "saved",
          requestId: request.requestId,
          save: simulation.serialize(),
          snapshot: simulation.getSnapshot(perspectivePlayerId, false),
        });
        return;
      case "replay":
        if (simulation === undefined) throw new Error("Simulation has not started");
        respond({ type: "replay", requestId: request.requestId, replay: simulation.getReplay() });
        return;
      case "load":
        simulation = GameSimulation.fromSerialized(request.save);
        perspectivePlayerId = request.perspectivePlayerId;
        paused = false;
        speedQuarterAccumulator = 0;
        respond({
          type: "ready",
          requestId: request.requestId,
          snapshot: simulation.getSnapshot(perspectivePlayerId, false),
        });
        return;
    }
  } catch (error) {
    respond({
      type: "error",
      ...("requestId" in request ? { requestId: request.requestId } : {}),
      message: error instanceof Error ? error.message : String(error),
    });
  }
});

// This host schedules fixed steps; elapsed time never enters authoritative state.
setInterval(() => {
  if (simulation === undefined || paused || simulation.ended) return;
  speedQuarterAccumulator += Math.trunc(speed * 4);
  const ticks = Math.trunc(speedQuarterAccumulator / 4);
  speedQuarterAccumulator %= 4;
  if (ticks <= 0) return;
  simulation.advance(ticks);
  if (simulation.ended || simulation.tick % 2 === 0) snapshot(false);
}, 50);
