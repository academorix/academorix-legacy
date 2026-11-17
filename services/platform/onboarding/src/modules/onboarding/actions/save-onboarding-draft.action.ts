import { defineAction } from "../../../../../../lib/kit/declaration";

export const saveOnboardingDraft = defineAction({
  key: "onboarding_draft.save",
  doc: null,
  endpoint: { method: "PATCH", path: "/onboarding/runs/:runId/draft" },
  permission: "member",
  idempotency: { op: "saveOnboardingDraft:{req.runId}" },
  audit: null,
  prepare: { file: "../services/run-handlers.service", export: "prepareDraft" },
  input: "DraftRequest",
  output: "JourneyRunWire",
  typeImports: [{ from: "../../../../wire", names: ["DraftRequest", "JourneyRunWire"] }],
  handler: { file: "../services/run-handlers.service", export: "saveDraftHandler" },
});
