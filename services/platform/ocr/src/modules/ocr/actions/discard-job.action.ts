// Academorix file contract:
// Purpose: The `PUT /ocr/jobs/:id/discard` action (key `job.discard`).
// Boundary: what discard-job.action declares and nothing the rest of the ocr module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** The `PUT /ocr/jobs/:id/discard` action (key `job.discard`). */
export const discardJob = defineAction({
  key: "job.discard",
  doc: null,
  endpoint: { method: "PUT", path: "/ocr/jobs/:id/discard" },
  permission: "member",
  idempotency: { op: "discardJob:{req.id}" },
  audit: { action: "ocr_job.discarded" },
  input: "TransitionRequest",
  output: "OcrJobWire",
  typeImports: [{ from: "../../../../wire", names: ["OcrJobWire", "TransitionRequest"] }],
  handler: { file: "../services/ocr-job-handlers.service", export: "discardJobHandler" },
});
