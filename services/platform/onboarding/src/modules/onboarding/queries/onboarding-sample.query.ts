// Academorix file contract:
// Purpose: The `GET /onboarding/sample` query (key `onboarding_sample.get`).
// Boundary: what onboarding-sample.query declares and nothing the rest of the onboarding module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineQuery } from "../../../../../../lib/kit/declaration";

/** The `GET /onboarding/sample` query (key `onboarding_sample.get`). */
export const onboardingSample = defineQuery({
  key: "onboarding_sample.get",
  doc: null,
  endpoint: { method: "GET", path: "/onboarding/sample" },
  permission: "member",
  input: null,
  output: "SampleStateWire",
  typeImports: [{ from: "../../../../sample", names: ["SampleStateWire"] }],
  handler: { file: "../../../../sample", export: "sampleStateHandler" },
});
