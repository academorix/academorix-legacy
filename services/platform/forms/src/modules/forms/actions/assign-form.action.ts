// Academorix file contract:
// Purpose: Choose which published form a target (registration, enrolment) asks, or none.
// Boundary: what assign-form.action declares and nothing the rest of the forms module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** Choose which published form a target (registration, enrolment) asks, or none. */
export const assignForm = defineAction({
  key: "form.assign",
  doc: "Choose which published form a target (registration, enrolment) asks, or none.",
  endpoint: { method: "PUT", path: "/forms/targets/:target" },
  permission: {
    key: "settings.tenant.edit",
    scope: { from: { file: "../services/forms-handlers.service", export: "academyRoot" } },
  },
  idempotency: { op: "assign:{req.target}" },
  audit: { action: "form_definition.assigned" },
  prepare: { file: "../services/forms-handlers.service", export: "prepareAssign" },
  input: "AssignRequest",
  output: "{ target: string; formKey: string | null }",
  typeImports: [{ from: "../../../../wire", names: ["AssignRequest"] }],
  handler: { file: "../services/forms-handlers.service", export: "assignFormHandler" },
});
