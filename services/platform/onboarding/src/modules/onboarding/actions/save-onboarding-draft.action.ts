// Academorix file contract:
// Purpose: The `PATCH /onboarding/runs/:runId/draft` action (key `onboarding_draft.save`).
// Boundary: what save-onboarding-draft.action declares and nothing the rest of the onboarding module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** The `PATCH /onboarding/runs/:runId/draft` action (key `onboarding_draft.save`). */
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
