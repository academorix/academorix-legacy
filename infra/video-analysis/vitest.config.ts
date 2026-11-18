import { defineConfig } from "vitest/config";

// These tests synthesise whole CDK stacks (the cost-guard test synthesises every stack). A synth takes
// 2.6 to 7 s on a loaded CI runner, so vitest's 5 s default failed the suite on machine load, not on a
// fault (train 5, run 44335836921, "no budget here" at 6628 ms). 30 s still fails a test that truly
// hangs, and no retry is used (the same limit as infra/platform).
export default defineConfig({
  test: {
    testTimeout: 30_000,
  },
});
