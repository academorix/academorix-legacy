import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// Pure-logic unit tests only (no React Native runtime): node environment.
export default defineConfig({
  resolve: {
    alias: [{ find: /^@\//, replacement: fileURLToPath(new URL("./", import.meta.url)) }],
  },
  // Workspace packages resolve to src/ through the `academorix-source` export condition.
  ssr: { resolve: { conditions: ["academorix-source", "node", "development|production"] } },
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.mjs"],
    environment: "node",
  },
});
