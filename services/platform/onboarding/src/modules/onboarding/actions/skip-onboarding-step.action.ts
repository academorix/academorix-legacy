// Academorix file contract:
// Purpose: The `PUT /onboarding/runs/:runId/steps/:stepId/skip` action (key `onboarding_step.skip`).
// Boundary: what skip-onboarding-step.action declares and nothing the rest of the onboarding module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** The `PUT /onboarding/runs/:runId/steps/:stepId/skip` action (key `onboarding_step.skip`). */
export const skipOnboardingStep = defineAction({
  key: "onboarding_step.skip",
  doc: null,
  endpoint: { method: "PUT", path: "/onboarding/runs/:runId/steps/:stepId/skip" },
  permission: "member",
  idempotency: { op: "skipOnboardingStep:{req.runId}" },
  audit: null,
  input: "StepRequest",
  output: "JourneyRunWire",
  typeImports: [{ from: "../../../../wire", names: ["StepRequest", "JourneyRunWire"] }],
  handler: { file: "../services/run-handlers.service", export: "skipStepHandler" },
});
