// Academorix file contract:
// Purpose: The `GET /forms` query (key `form.list`).
// Boundary: what list-forms.query declares and nothing the rest of the forms module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineQuery } from "../../../../../../lib/kit/declaration";

/** The `GET /forms` query (key `form.list`). */
export const listForms = defineQuery({
  key: "form.list",
  doc: null,
  endpoint: { method: "GET", path: "/forms" },
  permission: {
    key: "settings.tenant.view",
    scope: { from: { file: "../services/forms-handlers.service", export: "academyRoot" } },
  },
  input: null,
  output: "{ items: FormSummaryWire[]; assignments: FormAssignmentWire[] }",
  typeImports: [{ from: "../../../../wire", names: ["FormAssignmentWire", "FormSummaryWire"] }],
  handler: { file: "../services/forms-handlers.service", export: "listFormsHandler" },
});
