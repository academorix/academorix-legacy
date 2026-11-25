import { defineConfig } from "tsdown";

// Structure Wave D (docs/plans/structure-v2.md): builds resolve dist/; dev tools resolve src/ through the
// `academorix-source` export condition. Unbundled: one output file per source file.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/integrations.ts",
    "src/company-facts.ts",
    "src/generated/id-types.ts",
  ],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
