import { defineAction } from "../../../../../../lib/kit/declaration";

/** The `PATCH /ocr/jobs/:id/fields/:key` action (key `field.edit`). */
export const editField = defineAction({
  key: "field.edit",
  doc: null,
  endpoint: { method: "PATCH", path: "/ocr/jobs/:id/fields/:key" },
  permission: "member",
  idempotency: { op: "editField:{req.id}:{req.key}" },
  audit: null,
  prepare: { file: "../services/ocr-job-handlers.service", export: "prepareEditField" },
  finish: { file: "../services/ocr-job-handlers.service", export: "finishEditField" },
  input: "EditFieldRequest",
  output: "OcrJobWire",
  typeImports: [{ from: "../../../../wire", names: ["EditFieldRequest", "OcrJobWire"] }],
  handler: { file: "../services/ocr-job-handlers.service", export: "editFieldHandler" },
});
