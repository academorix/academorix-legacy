import { defineConfig } from "tsdown";

// Structure Wave D (cbc6fc6270:docs/plans/structure-v2.md): builds resolve dist/; dev tools resolve src/ through the
// `academorix-source` export condition. Unbundled: one output file per source file. Platform neutral: the same
// build runs in Electron main, the browser and React Native.
export default defineConfig({
  entry: ["src/index.ts", "src/drivers/index.ts", "src/memory/index.ts", "src/testing/index.ts"],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
