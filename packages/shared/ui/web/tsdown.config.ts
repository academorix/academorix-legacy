import { defineConfig } from "tsdown";

// Builds resolve dist/; dev tools resolve src/ through the `academorix-source` export condition.
export default defineConfig({
  entry: ["src/index.ts", "src/core/lock/index.ts"],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
