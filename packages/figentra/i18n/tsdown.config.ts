import { defineConfig } from "tsdown";

// Structure Wave D (docs/plans/structure-v2.md): builds resolve dist/; dev tools resolve src/ through the
// `academorix-source` export condition. Unbundled: one output file per source file. The entries span the
// package root, so dist/ mirrors it (dist/<path from the package root>).
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/react/index.ts",
    "src/native/index.ts",
    "src/web/index.ts",
    "src/web/fallback.tsx",
    "src/check/check.ts",
    "src/check/fallback-isolation.ts",
    "definitions/index.ts",
    "definitions/locales.ts",
  ],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
