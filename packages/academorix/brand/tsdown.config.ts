import { defineConfig } from "tsdown";

// Structure Wave D (docs/plans/structure-v2.md): builds resolve dist/; dev tools resolve src/ through the
// `academorix-source` export condition. Unbundled: one output file per source file. The entries span the
// package root, so dist/ mirrors it (dist/<path from the package root>).
export default defineConfig({
  entry: [
    "pictograms.ts",
    "sport-patterns.ts",
    "card-frames.ts",
    "theme-definitions.ts",
    "illustrations.ts",
    "avatars.ts",
    "characters.ts",
    "splash.ts",
    "ai-mark.ts",
    "ai-states.ts",
    "key-green.ts",
    "app-icons.ts",
  ],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
