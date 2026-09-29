import { defineConfig } from "vitest/config";

// Pure-logic unit tests only (no React Native runtime): lib/**/*.test.ts, node environment.
export default defineConfig({
  test: {
    include: ["lib/**/*.test.ts"],
    environment: "node",
  },
});
