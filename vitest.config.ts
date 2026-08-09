import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts", "packages/**/*.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: ["packages/sim/src/**/*.ts"],
      exclude: ["**/*.d.ts", "**/worker.ts"],
    },
  },
});
