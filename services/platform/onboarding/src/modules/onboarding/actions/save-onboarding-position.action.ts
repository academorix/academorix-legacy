// Academorix file contract:
// Purpose: Resume on the step left: records \
// Boundary: what save-onboarding-position.action declares and nothing the rest of the onboarding module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** Resume on the step left: records \ */
export const saveOnboardingPosition = defineAction({
  key: "onboarding_position.save",
  doc: `Resume on the step left: records \`lastStep\` only. The run's status, steps, answers and draft
never change, and a complete run ignores it. Same ownership as every other run write.`,
  endpoint: { method: "PUT", path: "/onboarding/runs/:runId/position" },
  permission: "member",
  idempotency: { op: "saveOnboardingPosition:{req.runId}" },
  audit: null,
  input: "PositionRequest",
  output: "JourneyRunWire",
  typeImports: [{ from: "../../../../wire", names: ["PositionRequest", "JourneyRunWire"] }],
  handler: { file: "../services/run-handlers.service", export: "savePositionHandler" },
});
