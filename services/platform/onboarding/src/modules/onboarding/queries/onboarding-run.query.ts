import { defineQuery } from "../../../../../../lib/kit/declaration";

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
