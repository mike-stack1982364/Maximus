import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { defineConfig } from "vite";

const webRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig(({ command }) => ({
  base: command === "build" ? "./" : "/",
  plugins: [
    {
      name: "axiarch-precache-manifest",
      apply: "build",
      closeBundle() {
        const distDirectory = path.join(webRoot, "dist");
        const assetsDirectory = path.join(distDirectory, "assets");
        const assets = readdirSync(assetsDirectory)
          .filter((filename) => /\.(?:css|js|wasm)$/.test(filename))
          .sort()
          .map((filename) => `./assets/${filename}`);
        const digest = createHash("sha256");
        digest.update(JSON.stringify(assets));
        for (const filename of [
          "index.html",
          "manifest.webmanifest",
          "axiarch-mark.svg",
          "THIRD_PARTY_NOTICES.txt",
        ]) {
          digest.update(filename);
          digest.update(readFileSync(path.join(distDirectory, filename)));
        }
        const buildFingerprint = digest.digest("hex").slice(0, 20);
        writeFileSync(
          path.join(distDirectory, "precache-manifest.json"),
          `${JSON.stringify({ version: 1, buildFingerprint, assets }, null, 2)}\n`,
          "utf8",
        );

        const serviceWorkerPath = path.join(distDirectory, "sw.js");
        const serviceWorker = readFileSync(serviceWorkerPath, "utf8");
        const token = "__AXIARCH_BUILD_FINGERPRINT__";
        if (!serviceWorker.includes(token)) {
          throw new Error("Service-worker build fingerprint token is missing");
        }
        writeFileSync(serviceWorkerPath, serviceWorker.replaceAll(token, buildFingerprint), "utf8");
      },
    },
  ],
  build: {
    target: "es2022",
    sourcemap: false,
    chunkSizeWarningLimit: 1_500,
    rollupOptions: {
      output: {
        manualChunks(moduleId) {
          if (moduleId.includes("/phaser/")) return "phaser";
          if (moduleId.includes("packages/sim") || moduleId.includes("packages/protocol")) {
            return "simulation";
          }
          return undefined;
        },
      },
    },
  },
}));
