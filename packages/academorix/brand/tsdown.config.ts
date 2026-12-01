import { defineConfig } from "tsdown";

// Structure Wave D (assets/docs/plans/structure-v2.md): builds resolve dist/; dev tools resolve src/ through the
// `academorix-source` export condition. Unbundled: one output file per source file. The entries span the
// package root, so dist/ mirrors it (dist/<path from the package root>).
export default defineConfig({
  entry: [
    "src/core/pictograms.ts",
    "src/core/sport-patterns.ts",
    "src/core/card-frames.ts",
    "src/core/theme-definitions.ts",
    "src/core/illustrations.ts",
    "src/core/avatars.ts",
    "src/core/characters.ts",
    "src/core/splash.ts",
    "src/core/ai-mark.ts",
    "src/core/ai-states.ts",
    "src/core/key-green.ts",
    "app-icons.ts",
  ],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
