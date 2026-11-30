import { defineConfig } from "tsdown";

// Same build as the other shared packages: dist/ for builds, src/ for dev tools and tests through the
// `academorix-source` export condition. Unbundled: one output file per source file.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/core/model/index.ts",
    "src/core/react/index.ts",
    "src/core/native/index.ts",
  ],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
