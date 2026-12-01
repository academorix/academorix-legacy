// Academorix file contract:
// Purpose: Settings → Integrations → Footbar: connection counts, the weekly meter, webhook health.
// Boundary: what footbar-integration.query declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md

import { defineQuery } from "#lib/kit/declaration";

/** Settings → Integrations → Footbar: connection counts, the weekly meter, webhook health. */
export const footbarIntegration = defineQuery({
  key: "footbar_integration.get",
  doc: "Settings → Integrations → Footbar: connection counts, the weekly meter, webhook health.",
  endpoint: { method: "GET", path: "/wearables/footbar-integration" },
  permission: { key: "settings.tenant.view", scope: null },
  finish: { file: "../services/integration.service", export: "finishFootbarIntegration" },
  input: null,
  output: "FootbarIntegrationWire",
  typeImports: [{ from: "../services/integration.service", names: ["FootbarIntegrationWire"] }],
  handler: { file: "../services/integration.service", export: "footbarIntegrationHandler" },
  meta: { risk: "L0", module: "wearables" }, // gate first (ACA-2583)
});
