import { defineQuery } from "../../../../../../lib/kit/declaration";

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
