// Academorix file contract:
// Purpose: Throw the open draft away; the published versions (and their submissions) stay untouched.
// Boundary: what discard-draft.action declares and nothing the rest of the forms module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** Throw the open draft away; the published versions (and their submissions) stay untouched. */
export const discardDraft = defineAction({
  key: "draft.discard",
  doc: "Throw the open draft away; the published versions (and their submissions) stay untouched.",
  endpoint: { method: "DELETE", path: "/forms/:key/draft" },
  permission: {
    key: "settings.tenant.edit",
    scope: { from: { file: "../services/forms-handlers.service", export: "academyRoot" } },
  },
  idempotency: { op: "discardDraft:{req.key}" },
  audit: { action: "form_definition.draft_discarded" },
  prepare: { file: "../services/forms-handlers.service", export: "prepareKey" },
  input: "PublishRequest",
  output: "{ key: string; version: number }",
  typeImports: [{ from: "../../../../wire", names: ["PublishRequest"] }],
  handler: { file: "../services/forms-handlers.service", export: "discardDraftHandler" },
});
