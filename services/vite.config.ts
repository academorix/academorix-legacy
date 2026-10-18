import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "~encore": path.resolve(import.meta.dirname, "./encore.gen") },
  },
  // Structure Wave D: workspace packages resolve to src/ in tests; the rest are Vite's default server conditions.
  ssr: {
    resolve: { conditions: ["academorix-source", "module", "node", "development|production"] },
  },
  test: {
    include: ["**/*.test.ts"],
    exclude: ["node_modules/**", "encore.gen/**"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
