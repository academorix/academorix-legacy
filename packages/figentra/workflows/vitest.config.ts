import { defineConfig } from "vitest/config";

// Structure Wave D: `@academorix/db` resolves to src/ in tests; the rest are Vite's default server conditions.
export default defineConfig({
  ssr: {
    resolve: { conditions: ["academorix-source", "module", "node", "development|production"] },
  },
});
