import { defineConfig } from "tsdown";

// Structure Wave D: builds resolve dist/; dev tools resolve src/ through the `academorix-source`
// export condition. Unbundled: one output file per source file; the entries span the package root.
export default defineConfig({
  entry: ["src/feedback.ts", "src/names.ts", "src/opening.ts", "src/person.ts", "src/web/index.ts"],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
