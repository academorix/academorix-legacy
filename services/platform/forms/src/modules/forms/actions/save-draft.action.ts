import { defineAction } from "../../../../../../lib/kit/declaration";

/** The `PUT /forms/:key/draft` action (key `draft.save`). */
export const saveDraft = defineAction({
  key: "draft.save",
  doc: null,
  endpoint: { method: "PUT", path: "/forms/:key/draft" },
  permission: {
    key: "settings.tenant.edit",
    scope: { from: { file: "../services/forms-handlers.service", export: "academyRoot" } },
  },
  idempotency: { op: "saveDraft:{req.key}" },
  audit: { action: "form_definition.draft_saved" },
  prepare: { file: "../services/forms-handlers.service", export: "prepareKey" },
  input: "SaveDraftRequest",
  output: "FormVersionWire",
  typeImports: [{ from: "../../../../wire", names: ["FormVersionWire", "SaveDraftRequest"] }],
  handler: { file: "../services/forms-handlers.service", export: "saveDraftHandler" },
});
