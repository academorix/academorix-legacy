import { defineConfig } from "vitest/config";

// Structure Wave D: workspace packages resolve to src/ in tests through the `academorix-source` export
// condition. No `module` condition (see services/vitest.config.ts): Vitest also hands these to Node.
export default defineConfig({
  ssr: { resolve: { conditions: ["academorix-source", "node", "development|production"] } },
  // Every test here renders whole emails (CPU-bound, ~0.1 s each alone). The pre-push hook runs this
  // package beside the full backend suite, where two renders took 6-8 s and hit the 5 s default.
  test: { testTimeout: 30_000 },
});
