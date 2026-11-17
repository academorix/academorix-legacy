// Academorix file contract:
// Purpose: The `GET /forms/:key/draft` query (key `draft.get`).
// Boundary: what get-draft.query declares and nothing the rest of the forms module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineQuery } from "../../../../../../lib/kit/declaration";

/** The `GET /forms/:key/draft` query (key `draft.get`). */
export const getDraft = defineQuery({
  key: "draft.get",
  doc: null,
  endpoint: { method: "GET", path: "/forms/:key/draft" },
  permission: {
    key: "settings.tenant.view",
    scope: { from: { file: "../services/forms-handlers.service", export: "academyRoot" } },
  },
  prepare: { file: "../services/forms-handlers.service", export: "prepareKey" },
  input: "{ key: string }",
  output: "FormVersionWire",
  typeImports: [{ from: "../../../../wire", names: ["FormVersionWire"] }],
  handler: { file: "../services/forms-handlers.service", export: "getDraftHandler" },
});
