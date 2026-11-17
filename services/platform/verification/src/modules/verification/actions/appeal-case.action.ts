// Academorix file contract:
// Purpose: The subject asks a reviewer to look again at a rejection: once per case, within APPEAL_WINDOW_DAYS.
// Boundary: what appeal-case.action declares and nothing the rest of the verification module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** The subject asks a reviewer to look again at a rejection: once per case, within APPEAL_WINDOW_DAYS. */
export const appealCase = defineAction({
  key: "case.appeal",
  doc: `The subject asks a reviewer to look again at a rejection: once per case, within
APPEAL_WINDOW_DAYS. No free text (it would be unreviewed personal data); the case goes back to
\`needs_review\` and into the reviewer queue.`,
  endpoint: { method: "POST", path: "/verification/cases/:id/appeal" },
  permission: "member",
  idempotency: { op: "appeal:{req.id}" },
  audit: { action: "verification_case.appealed" },
  input: '{ id: string; idempotencyKey: Header<"Idempotency-Key"> }',
  output: "VerificationCaseWire",
  typeImports: [{ from: "../../../../wire", names: ["VerificationCaseWire"] }],
  handler: { file: "../../../../cases", export: "appealCaseHandler" },
});
