import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// Pure-logic unit tests only (no React Native runtime): node environment.
export default defineConfig({
  // `@/` is the app root (tsconfig paths), for pure-logic modules that import it at runtime.
  resolve: {
    alias: [{ find: /^@\//, replacement: fileURLToPath(new URL("./", import.meta.url)) }],
  },
  // Structure Wave D: workspace packages resolve to src/ through the `academorix-source` export condition.
  // No `module` condition (see services/vite.config.ts): Vitest also hands these to Node.
  ssr: { resolve: { conditions: ["academorix-source", "node", "development|production"] } },
  test: {
    include: [
      "lib/**/*.test.ts",
      "walkthroughs/**/*.test.ts",
      "components/**/*.test.ts",
      "scripts/**/*.test.ts",
      "scripts/**/*.test.mjs",
      "store/**/*.test.ts",
      "peripherals/**/*.test.ts",
      "modules/**/*.test.ts",
      "modules/**/*.test.mjs",
    ],
    environment: "node",
  },
});
