# documents

The review queue over people's document records, file slots, expiry reminders, the versioned
template library and e-signature. People owns the records (add / edit / verify / reject); this
service keeps a read model fed by `people.document-changed`.

| Endpoint                                                       | Method     | Path                                                             | Access                                                                |
| -------------------------------------------------------------- | ---------- | ---------------------------------------------------------------- | --------------------------------------------------------------------- |
| `documentQueue`                                                | GET        | `/documents/queue`                                               | `documents.manage`                                                    |
| `rejectDocument`                                               | PUT        | `/documents/:documentId/reject`                                  | `documents.manage`; made in people, mirrored here, the family is told |
| `attachDocumentFile`                                           | PUT        | `/documents/:documentId/file`                                    | guardian of the child or staff; a new copy returns it to the queue    |
| `myDocuments`                                                  | GET        | `/documents/mine`                                                | guardian: children's records + forms to sign                          |
| `runExpiryReminders`                                           | POST       | `/documents/reminders/run`                                       | staff (the cron runs it daily for every academy)                      |
| `documentTemplates` / `saveDocumentTemplate`                   | GET / POST | `/documents/templates`                                           | `documents.templates.manage` (read also `documents.signatures.send`)  |
| `sendForSignature`                                             | POST       | `/documents/signature-requests`                                  | `documents.signatures.send`                                           |
| `signatureRequests` / `signatureRequest`                       | GET        | `/documents/signature-requests[/:id]`                            | staff; guardians see those addressed to them                          |
| `signDocument` / `declineSignature` / `cancelSignatureRequest` | PUT        | `/documents/signature-requests/:requestId/{sign,decline,cancel}` | signer / staff                                                        |
| `signedFormPdf`                                                | GET        | `/documents/signature-requests/:id/pdf?lang=en\|ar`              | the guardians it was addressed to + `documents.signatures.send` staff |

- The queue row carries the whole record (issue date, uploader, verifier, masked number) from
  the optional `details` on `people.document-changed`; the full number never leaves people.
- Files arrive through the files service's signed URLs: the http adapter's `attachDocumentFile`
  requests a slot, PUTs the bytes to the private bucket, completes it, then attaches the id.
- Cron `documents-expiry-reminders` (06:00 daily): 30 / 14 / 7 / 0 days, once per threshold.
- Templates are **versioned** (`template_versions`, append-only); a request keeps its version.
- A **signature is immutable** (`signatures`, append-only trigger): signer, time, typed name,
  drawn SVG path, SHA-256 of `signingCanonical(...)`, and a hash of the device hint.

- The **signed PDF** (`pdf/`, `signedFormPdf`) is rebuilt per request from the immutable signature
  and the template version it was sent with — never stored (so no virus-scan or retention copy to
  manage): academy name, athlete, signer, UTC signing time, validity, the exact signed text, the
  typed name and the drawn stroke, the request id and the SHA-256, plus a line saying whether the
  stored text still reproduces that hash. English or Arabic (RTL, Latin digits) on the shared brand
  kit in `services/lib/pdf-brand`. Only a `signed` request has one; each download is audited as
  `signature_request.exported` (ids and format, never content).

Tests: `documents.test.ts` (6, incl. isolation + the signed PDF), `isolation.test.ts`,
`pdf/signed-form-pdf.test.ts` (render EN + AR, mismatch variant, pagination, helpers),
`migrations.test.ts` (2).
