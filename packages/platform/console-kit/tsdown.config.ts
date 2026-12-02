import { defineConfig } from "tsdown";

// Builds resolve dist/; dev tools resolve src/ through the `academorix-source` export condition.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/core/datetime.ts",
    "src/core/number-format.ts",
    "src/core/page-crumb.ts",
    "src/core/format-region.ts",
    "src/core/use-persistent-flag.ts",
    "src/core/toolbar-toggle.tsx",
  ],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
