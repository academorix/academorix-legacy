// Academorix file contract:
// Purpose: The `GET /ocr/jobs/:id` query (key `job.get`).
// Boundary: what get-job.query declares and nothing the rest of the ocr module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineQuery } from "../../../../../../lib/kit/declaration";

/** The `GET /ocr/jobs/:id` query (key `job.get`). */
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
