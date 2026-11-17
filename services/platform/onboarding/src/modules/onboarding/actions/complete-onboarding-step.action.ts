// Academorix file contract:
// Purpose: The `PUT /onboarding/runs/:runId/steps/:stepId/complete` action (key `onboarding_step.complete`).
// Boundary: what complete-onboarding-step.action declares and nothing the rest of the onboarding module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** The `PUT /onboarding/runs/:runId/steps/:stepId/complete` action (key `onboarding_step.complete`). */
export const completeOnboardingStep = defineAction({
  key: "onboarding_step.complete",
  doc: null,
  endpoint: { method: "PUT", path: "/onboarding/runs/:runId/steps/:stepId/complete" },
  permission: "member",
  idempotency: { op: "completeOnboardingStep:{req.runId}" },
  audit: null,
  prepare: { file: "../services/run-handlers.service", export: "prepareComplete" },
  input: "CompleteRequest",
  output: "JourneyRunWire",
  typeImports: [{ from: "../../../../wire", names: ["CompleteRequest", "JourneyRunWire"] }],
  handler: { file: "../services/run-handlers.service", export: "completeStepHandler" },
});
