import { defineConfig } from "vitest/config";

// Pure-logic unit tests only (no React Native runtime): node environment.
export default defineConfig({
  test: {
    include: [
      "lib/**/*.test.ts",
      "walkthroughs/**/*.test.ts",
      "components/**/*.test.ts",
      "scripts/**/*.test.ts",
      "scripts/**/*.test.mjs",
    ],
    environment: "node",
  },
});
