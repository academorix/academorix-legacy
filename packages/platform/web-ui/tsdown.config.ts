import { defineConfig } from "tsdown";

// Builds resolve dist/; dev tools resolve src/ through the `academorix-source` export condition.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/core/*/index.ts",
    "src/core/feedback/*.ts",
    "src/core/ai/*.ts",
    "src/core/overlays/*.ts",
    "src/core/pickers/*.ts",
    "src/core/kpi/*.ts",
    "src/core/rail/*.ts",
    "src/core/code-field/*.ts",
    "src/core/links/external-link.tsx",
    "src/core/mark.tsx",
    "src/core/use-latest.ts",
    "!src/**/__tests__/**",
  ],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
