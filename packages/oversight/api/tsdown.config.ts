import { defineConfig } from "tsdown";

// Structure Wave D (cbc6fc6270:docs/plans/structure-v2.md): builds resolve dist/; dev tools resolve src/ through the
// `academorix-source` export condition. Unbundled: one output file per source file.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/core/react/index.tsx",
    "src/core/fixture/index.ts",
    "src/core/fixture/demo-proofs.ts",
    "src/core/approval-engine/index.ts",
    "src/core/device-vault/index.ts",
    "src/core/privacy/index.ts",
    "src/core/checklist/index.ts",
    "src/core/http/index.ts",
    "src/core/http/mock-server.ts",
  ],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
