import { defineConfig } from "tsdown";

// Structure Wave D: builds resolve dist/; dev tools resolve src/ through the `academorix-source`
// export condition. Unbundled: one output file per source file; the entries span the package root.
export default defineConfig({
  entry: [
    "src/core/feedback.ts",
    "src/core/names.ts",
    "src/core/opening.ts",
    "src/core/person.ts",
    "src/core/web/index.ts",
  ],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
