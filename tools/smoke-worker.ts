import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import type { WorkerRequest, WorkerResponse } from "@axiarch/protocol";

const assetsDirectory = path.resolve("apps/web/dist/assets");
const emittedAssetFiles = await readdir(assetsDirectory);
const workerAsset = emittedAssetFiles.find(
  (filename) => filename.startsWith("worker-") && filename.endsWith(".js"),
);
if (!workerAsset)
  throw new Error("Production simulation worker asset was not found; run build first");
const precacheManifest = JSON.parse(
  await readFile(path.resolve("apps/web/dist/precache-manifest.json"), "utf8"),
) as { assets?: unknown; buildFingerprint?: unknown };
if (
  !Array.isArray(precacheManifest.assets) ||
  !precacheManifest.assets.includes(`./assets/${workerAsset}`)
) {
  throw new Error("Production simulation worker is absent from the atomic offline precache");
}
if (
  typeof precacheManifest.buildFingerprint !== "string" ||
  !/^[a-f0-9]{20}$/.test(precacheManifest.buildFingerprint)
) {
  throw new Error("Production precache manifest has no valid build fingerprint");
}
const precachedAssets = new Set(
  precacheManifest.assets.filter((asset): asset is string => typeof asset === "string"),
);
const missingBundleAssets = emittedAssetFiles
  .filter((filename) => /\.(?:css|js|wasm)$/.test(filename))
  .map((filename) => `./assets/${filename}`)
  .filter((asset) => !precachedAssets.has(asset));
if (missingBundleAssets.length > 0) {
  throw new Error(`Production precache omits emitted assets: ${missingBundleAssets.join(", ")}`);
}
const builtServiceWorker = await readFile(path.resolve("apps/web/dist/sw.js"), "utf8");
if (
  builtServiceWorker.includes("__AXIARCH_BUILD_FINGERPRINT__") ||
  !builtServiceWorker.includes(precacheManifest.buildFingerprint) ||
  !/precacheManifest\??\.buildFingerprint/.test(builtServiceWorker)
) {
  throw new Error("Built service-worker bytes are not tied to the current asset generation");
}

const bootstrap = `
const { parentPort, workerData } = require("node:worker_threads");
if (!parentPort) throw new Error("Missing worker parent port");
globalThis.postMessage = (message) => parentPort.postMessage(message);
globalThis.addEventListener = (type, listener) => {
  if (type === "message") parentPort.on("message", (data) => listener({ data }));
};
import(workerData.entry).catch((error) => {
  parentPort.postMessage({ type: "error", message: error instanceof Error ? error.message : String(error) });
});
`;

const worker = new Worker(bootstrap, {
  eval: true,
  workerData: { entry: pathToFileURL(path.join(assetsDirectory, workerAsset)).href },
});

function post(request: WorkerRequest): void {
  worker.postMessage(request);
}

function waitFor(
  predicate: (response: WorkerResponse) => boolean,
  timeoutMilliseconds = 8_000,
): Promise<WorkerResponse> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      worker.off("message", onMessage);
      reject(new Error("Timed out waiting for the production worker response"));
    }, timeoutMilliseconds);
    const onMessage = (value: unknown): void => {
      const response = value as WorkerResponse;
      if (response.type === "error") {
        clearTimeout(timeout);
        worker.off("message", onMessage);
        reject(new Error(response.message));
        return;
      }
      if (!predicate(response)) return;
      clearTimeout(timeout);
      worker.off("message", onMessage);
      resolve(response);
    };
    worker.on("message", onMessage);
  });
}

try {
  const readyPromise = waitFor((response) => response.type === "ready" && response.requestId === 1);
  post({
    type: "start",
    requestId: 1,
    perspectivePlayerId: 1,
    config: {
      seed: 7_771,
      mapWidth: 40,
      mapHeight: 30,
      players: [
        { id: 1, name: "Worker smoke", controller: "human" },
        { id: 2, name: "Deterministic rival", controller: "ai", doctrine: "adaptive" },
      ],
    },
  });
  const ready = await readyPromise;
  if (ready.type !== "ready") throw new Error("Unexpected ready response");
  const unit = ready.snapshot.entities.find(
    (entity) => entity.category === "unit" && entity.ownerId === 1 && entity.unitType === "worker",
  );
  const node = ready.snapshot.resourceNodes.find((candidate) => candidate.visible);
  if (!unit || !node) throw new Error("Smoke seed did not expose a worker and resource node");

  const commandPromise = waitFor(
    (response) => response.type === "commandResult" && response.requestId === 2,
  );
  post({
    type: "command",
    requestId: 2,
    playerId: 1,
    intent: { kind: "gather", entityIds: [unit.id], nodeId: node.id },
  });
  const command = await commandPromise;
  if (command.type !== "commandResult" || !command.result.accepted) {
    throw new Error("Production worker rejected a valid gather command");
  }

  const advanced = await waitFor(
    (response) => response.type === "snapshot" && response.snapshot.tick >= 20,
  );
  if (advanced.type !== "snapshot") throw new Error("Unexpected snapshot response");
  post({ type: "pause", paused: true });

  const frozenPromise = waitFor(
    (response) => response.type === "snapshot" && response.requestId === 3,
  );
  post({ type: "snapshot", requestId: 3 });
  const frozen = await frozenPromise;
  if (frozen.type !== "snapshot") throw new Error("Unexpected frozen snapshot response");

  const savePromise = waitFor((response) => response.type === "saved" && response.requestId === 4);
  post({ type: "save", requestId: 4 });
  const saved = await savePromise;
  if (saved.type !== "saved") throw new Error("Unexpected save response");

  const replayPromise = waitFor(
    (response) => response.type === "replay" && response.requestId === 5,
  );
  post({ type: "replay", requestId: 5 });
  const replay = await replayPromise;
  if (replay.type !== "replay" || replay.replay.commands.length < 1) {
    throw new Error("Production worker replay omitted the accepted command");
  }

  const restoredPromise = waitFor(
    (response) => response.type === "ready" && response.requestId === 6,
  );
  post({
    type: "load",
    requestId: 6,
    perspectivePlayerId: 1,
    save: saved.save,
  });
  const restored = await restoredPromise;
  if (restored.type !== "ready" || restored.snapshot.stateHash !== frozen.snapshot.stateHash) {
    throw new Error("Production worker save/restore hash did not match");
  }

  process.stdout.write(
    `${JSON.stringify({
      workerAsset,
      tick: frozen.snapshot.tick,
      stateHash: frozen.snapshot.stateHash,
      replayCommands: replay.replay.commands.length,
      perspective: 1,
    })}\n`,
  );
} finally {
  await worker.terminate();
}
