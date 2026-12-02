import { defineConfig } from "tsdown";

// Structure Wave D (cbc6fc6270:docs/plans/structure-v2.md): builds resolve dist/; dev tools resolve src/ through the
// `academorix-source` export condition. Unbundled: one output file per source file. The entries span the
// package root, so dist/ mirrors it (dist/<path from the package root>).
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/core/react/index.ts",
    "src/core/native/index.ts",
    "src/core/web/index.ts",
    "src/core/web/fallback.tsx",
    "src/core/strings/index.ts",
    "src/core/strings/split.ts",
    "src/core/strings/scan.ts",
    "src/core/strings/trie.ts",
    "src/core/strings/indexed.ts",
    "src/core/check/check.ts",
    "src/core/check/fallback-isolation.ts",
    "src/core/definitions/index.ts",
    "src/core/definitions/locales.ts",
  ],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
