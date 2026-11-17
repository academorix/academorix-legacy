import { defineAction } from "../../../../../../lib/kit/declaration";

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
