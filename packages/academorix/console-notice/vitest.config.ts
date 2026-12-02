import { defineConfig } from "vitest/config";

// Structure Wave D: workspace packages resolve to src/ in tests through the `academorix-source` export
// condition. No `module` condition (see services/vitest.config.ts): Vitest also hands these to Node.
export default defineConfig({
  ssr: { resolve: { conditions: ["academorix-source", "node", "development|production"] } },
});
