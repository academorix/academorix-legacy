import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "~encore": path.resolve(import.meta.dirname, "./encore.gen") },
  },
  // Structure Wave D: workspace packages resolve to src/ in tests. No `module` condition: Vitest
  // also hands these to Node as --conditions, and @opentelemetry/semantic-conventions' `module`
  // build (via better-auth) uses directory imports Node can't load.
  ssr: {
    resolve: { conditions: ["academorix-source", "node", "development|production"] },
  },
  test: {
    include: ["**/*.test.ts"],
    exclude: ["node_modules/**", "encore.gen/**"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
