import { defineConfig } from "tsdown";

// Structure Wave D (cbc6fc6270:docs/plans/structure-v2.md): builds resolve dist/; dev tools resolve src/ through the
// `academorix-source` export condition. Unbundled: one output file per source file.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/core/better-auth/index.ts",
    "src/core/web/index.ts",
    "src/core/native/index.ts",
    "src/core/native/live.ts",
    "src/core/server/index.ts",
  ],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
