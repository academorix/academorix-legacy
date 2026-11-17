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
