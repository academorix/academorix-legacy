import { defineConfig } from "vitest/config";

// Pure-logic unit tests only (no React Native runtime): node environment.
export default defineConfig({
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
    ],
    environment: "node",
  },
});
