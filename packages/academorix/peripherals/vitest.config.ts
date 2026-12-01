import { defineConfig } from "vitest/config";

// Workspace packages resolve to src/ in tests through the `academorix-source` export condition (Structure Wave D).
export default defineConfig({
  ssr: { resolve: { conditions: ["academorix-source", "node", "development|production"] } },
});
