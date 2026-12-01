import { defineConfig } from "tsdown";

// Builds resolve dist/; dev tools resolve src/ through the `academorix-source` export condition.
// Two entries: the model (no three.js) and the scene engine (three.js stays external).
export default defineConfig({
  entry: ["src/index.ts", "src/core/scene/index.ts"],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
  external: [/^three/],
});
