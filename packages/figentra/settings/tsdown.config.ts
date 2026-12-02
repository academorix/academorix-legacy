import { defineConfig } from "tsdown";

// Structure Wave D (cbc6fc6270:docs/plans/structure-v2.md): builds resolve dist/; dev tools resolve src/ through the
// `academorix-source` export condition. Unbundled: one output file per source file.
export default defineConfig({
  entry: ["src/index.ts", "src/core/codegen/index.ts"],
  format: "esm",
  platform: "node",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
