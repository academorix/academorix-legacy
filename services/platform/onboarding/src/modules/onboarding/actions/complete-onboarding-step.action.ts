import { defineAction } from "../../../../../../lib/kit/declaration";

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
