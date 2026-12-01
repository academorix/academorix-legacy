import { defineConfig } from "tsdown";

// Structure Wave D (docs/plans/structure-v2.md): builds resolve dist/; dev tools resolve src/ through the
// `academorix-source` export condition. Unbundled: one output file per source file.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/groups/core.ts",
    "src/groups/academy.ts",
    "src/groups/coaching.ts",
    "src/groups/care.ts",
    "src/groups/money.ts",
    "src/groups/comms.ts",
    "src/groups/insights.ts",
    "src/integrations.ts",
    "src/company-facts.ts",
    "src/ai-mcp-cards.ts",
    "src/generated/id-types.ts",
  ],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
