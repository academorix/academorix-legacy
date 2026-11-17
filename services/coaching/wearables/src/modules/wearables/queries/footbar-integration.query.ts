import { defineQuery } from "../../../../../../lib/kit/declaration";

/** Settings → Integrations → Footbar: connection counts, the weekly meter, webhook health. */
export const footbarIntegration = defineQuery({
  key: "footbar_integration.get",
  doc: "Settings → Integrations → Footbar: connection counts, the weekly meter, webhook health.",
  endpoint: { method: "GET", path: "/wearables/footbar-integration" },
  permission: { key: "settings.tenant.view", scope: null },
  finish: { file: "../../../../integration", export: "finishFootbarIntegration" },
  input: null,
  output: "FootbarIntegrationWire",
  typeImports: [{ from: "../../../../integration", names: ["FootbarIntegrationWire"] }],
  handler: { file: "../../../../integration", export: "footbarIntegrationHandler" },
});
