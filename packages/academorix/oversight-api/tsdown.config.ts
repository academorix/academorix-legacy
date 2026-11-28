import { defineConfig } from "tsdown";

// Structure Wave D (docs/plans/structure-v2.md): builds resolve dist/; dev tools resolve src/ through the
// `academorix-source` export condition. Unbundled: one output file per source file.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/react/index.tsx",
    "src/fixture/index.ts",
    "src/fixture/demo-proofs.ts",
    "src/approvals/index.ts",
    "src/device-vault/index.ts",
    "src/privacy/index.ts",
    "src/checklist/index.ts",
    "src/enforcement/index.ts",
    "src/http/index.ts",
    "src/http/mock-server.ts",
  ],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
