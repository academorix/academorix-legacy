// Academorix file contract:
// Purpose: What a renderer draws: a published version only, for any member of the academy.
// Boundary: what get-published-form.query declares and nothing the rest of the forms module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineQuery } from "../../../../../../lib/kit/declaration";

/** What a renderer draws: a published version only, for any member of the academy. */
export const getPublishedForm = defineQuery({
  key: "published_form.get",
  doc: "What a renderer draws: a published version only, for any member of the academy.",
  endpoint: { method: "GET", path: "/forms/:key" },
  permission: "member",
  prepare: { file: "../services/forms-handlers.service", export: "prepareKey" },
  input: "GetPublishedRequest",
  output: "FormVersionWire",
  typeImports: [{ from: "../../../../wire", names: ["FormVersionWire", "GetPublishedRequest"] }],
  handler: { file: "../services/forms-handlers.service", export: "getPublishedFormHandler" },
});
