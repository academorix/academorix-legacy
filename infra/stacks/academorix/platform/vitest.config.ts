import { defineConfig } from "vitest/config";

// These tests synthesise whole CDK stacks (some twice in one test). A synth takes 1 to 7 s on a loaded CI
// runner, so vitest's 5 s default made the suite fail on machine load, not on a fault (PR 907, test M2 at
// 6.7 s). 30 s still fails a test that truly hangs.
export default defineConfig({
  test: {
    testTimeout: 30_000,
  },
});
