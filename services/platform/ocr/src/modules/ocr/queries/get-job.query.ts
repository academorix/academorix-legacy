import { defineQuery } from "../../../../../../lib/kit/declaration";

export const getJob = defineQuery({
  key: "job.get",
  doc: null,
  endpoint: { method: "GET", path: "/ocr/jobs/:id" },
  permission: "member",
  input: "{ id: string }",
  output: "OcrJobWire",
  typeImports: [{ from: "../../../../wire", names: ["OcrJobWire"] }],
  handler: { file: "../services/ocr-job-handlers.service", export: "getJobHandler" },
});
