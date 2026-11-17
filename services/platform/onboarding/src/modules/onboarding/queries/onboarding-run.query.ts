// Academorix file contract:
// Purpose: The `GET /onboarding/runs/:runId` query (key `onboarding_run.get`).
// Boundary: what onboarding-run.query declares and nothing the rest of the onboarding module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineQuery } from "../../../../../../lib/kit/declaration";

/** The `GET /onboarding/runs/:runId` query (key `onboarding_run.get`). */
export const onboardingRun = defineQuery({
  key: "onboarding_run.get",
  doc: null,
  endpoint: { method: "GET", path: "/onboarding/runs/:runId" },
  permission: "member",
  input: "{ runId: string }",
  output: "JourneyRunWire",
  typeImports: [{ from: "../../../../wire", names: ["JourneyRunWire"] }],
  handler: { file: "../services/run-handlers.service", export: "readRunHandler" },
});
