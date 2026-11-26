import { defineQuery } from "../../../lib/kit/declaration";

export const getJob = defineQuery({
  key: "job.get",
  doc: null,
  endpoint: { method: "GET", path: "/ocr/jobs/:id" },
  permission: "member",
  input: "{ id: string }",
  output: "OcrJobWire",
  typeImports: [{ from: "../endpoints", names: ["OcrJobWire"] }],
  handler: { file: "../endpoints", export: "getJobHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
