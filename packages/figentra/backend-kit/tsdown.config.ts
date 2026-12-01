import { defineConfig } from "tsdown";

// Structure Wave D (cbc6fc6270:docs/plans/structure-v2.md): CI and builds resolve dist/; dev tools resolve src/
// through the `academorix-source` export condition. One output file per source file, matching `./*`.
export default defineConfig({
  entry: ["src/index.ts", "src/core/*.ts", "!src/**/*.test.ts"],
  format: "esm",
  platform: "node",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
