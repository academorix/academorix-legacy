// Academorix file contract:
// Purpose: The `PUT /forms/:key/publish` action (key `form.publish`).
// Boundary: what publish-form.action declares and nothing the rest of the forms module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** The `PUT /forms/:key/publish` action (key `form.publish`). */
export const publishForm = defineAction({
  key: "form.publish",
  doc: null,
  endpoint: { method: "PUT", path: "/forms/:key/publish" },
  permission: {
    key: "settings.tenant.edit",
    scope: { from: { file: "../services/forms-handlers.service", export: "academyRoot" } },
  },
  idempotency: { op: "publish:{req.key}" },
  audit: { action: "form_definition.published" },
  prepare: { file: "../services/forms-handlers.service", export: "prepareKey" },
  input: "PublishRequest",
  output: "FormVersionWire",
  typeImports: [{ from: "../../../../wire", names: ["FormVersionWire", "PublishRequest"] }],
  handler: { file: "../services/forms-handlers.service", export: "publishFormHandler" },
});
