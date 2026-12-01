import { defineConfig } from "tsdown";

// Structure Wave D (cbc6fc6270:docs/plans/structure-v2.md): builds resolve dist/; dev tools resolve src/ through the
// `academorix-source` export condition. Unbundled: one output file per source file.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/core/groups/core.ts",
    "src/core/groups/academy.ts",
    "src/core/groups/coaching.ts",
    "src/core/groups/care.ts",
    "src/core/groups/money.ts",
    "src/core/groups/comms.ts",
    "src/core/groups/insights.ts",
    "src/core/integrations.ts",
    "src/core/company-facts.ts",
    "src/core/site/ai-mcp-cards.ts",
    "src/core/generated/id-types.ts",
  ],
  format: "esm",
  platform: "neutral",
  unbundle: true,
  fixedExtension: true,
  dts: true,
  clean: true,
});
