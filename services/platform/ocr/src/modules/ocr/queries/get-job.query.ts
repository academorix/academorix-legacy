// Academorix file contract:
// Purpose: get job query, part of the ocr module.
// Boundary: what get-job.query declares and nothing the rest of the ocr module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { defineQuery } from "#lib/kit/declaration";

export const getJob = defineQuery({
  key: "job.get",
  doc: null,
  endpoint: { method: "GET", path: "/ocr/jobs/:id" },
  permission: "member",
  input: "{ id: string }",
  output: "OcrJobWire",
  typeImports: [{ from: "../actions/endpoints.action", names: ["OcrJobWire"] }],
  handler: { file: "../actions/endpoints.action", export: "getJobHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
