// Academorix file contract:
// Purpose: The `POST /verification/cases/:id/consent` action (key `consent.record`).
// Boundary: what record-consent.action declares and nothing the rest of the verification module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** The `POST /verification/cases/:id/consent` action (key `consent.record`). */
export const recordConsent = defineAction({
  key: "consent.record",
  doc: null,
  endpoint: { method: "POST", path: "/verification/cases/:id/consent" },
  permission: "member",
  idempotency: { op: "consent:{req.id}" },
  audit: null,
  prepare: { file: "../../../../cases", export: "prepareConsent" },
  input: "ConsentRequest",
  output: "VerificationCaseWire",
  typeImports: [{ from: "../../../../wire", names: ["ConsentRequest", "VerificationCaseWire"] }],
  handler: { file: "../../../../cases", export: "recordConsentHandler" },
});
