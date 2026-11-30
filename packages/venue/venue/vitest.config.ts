import { defineConfig } from "vitest/config";

// Structure Wave D: workspace packages resolve to src/ in tests through the `academorix-source` export
// condition. No `module` condition (see services/vitest.config.ts): Vitest also hands these to Node.
export default defineConfig({
  // The scene tests build whole 3D venues (every kind, material and floor) and take 5 to 9 s on a busy
  // self-hosted runner; Vitest's 5 s default failed verify on 17 Nov (kinds.test.ts at 8.5 s, dispose.test.ts).
  test: { testTimeout: 30_000 },
  ssr: { resolve: { conditions: ["academorix-source", "node", "development|production"] } },
});
