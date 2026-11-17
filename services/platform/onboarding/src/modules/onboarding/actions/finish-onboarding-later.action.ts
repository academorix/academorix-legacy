// Academorix file contract:
// Purpose: The `PUT /onboarding/runs/:runId/finish-later` action (key `onboarding_run.finish_later`).
// Boundary: what finish-onboarding-later.action declares and nothing the rest of the onboarding module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** The `PUT /onboarding/runs/:runId/finish-later` action (key `onboarding_run.finish_later`). */
export const finishOnboardingLater = defineAction({
  key: "onboarding_run.finish_later",
  doc: null,
  endpoint: { method: "PUT", path: "/onboarding/runs/:runId/finish-later" },
  permission: "member",
  idempotency: { op: "finishOnboardingLater:{req.runId}" },
  audit: null,
  input: "RunRequest",
  output: "JourneyRunWire",
  typeImports: [{ from: "../../../../wire", names: ["RunRequest", "JourneyRunWire"] }],
  handler: { file: "../services/run-handlers.service", export: "finishLaterHandler" },
});
