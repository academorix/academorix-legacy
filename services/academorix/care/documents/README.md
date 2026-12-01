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

- `documentQueue` takes `uploadedBy` (a `usr_…` id) and `signatureRequests` takes `signerUserId`:
  the console's Guardian 360 Documents tab (12.28) reads the records a guardian added and the
  forms addressed to them. Both only narrow what the caller may already read.
- The queue row carries the whole record (issue date, uploader, verifier, masked number) from
  the optional `details` on `people.document-changed`; the full number never leaves people.
- Files arrive through the files service's signed URLs: the http adapter's `attachDocumentFile`
  requests a slot, PUTs the bytes to the private bucket, completes it, then attaches the id.
- Cron `documents-expiry-reminders` (06:00 daily): 30 / 14 / 7 / 0 days, once per threshold.
- Templates are **versioned** (`template_versions`, append-only); a request keeps its version.
- A **signature is immutable** (`signatures`, append-only trigger): signer, time, typed name,
  drawn SVG path, SHA-256 of `signingCanonical(...)`, and a hash of the device hint.

Tests: `documents.test.ts` (6, incl. isolation), `migrations.test.ts` (2), `order.test.ts` (the order of the writes).

## Generated files

`service.declaration.ts` declares the service (name, middlewares, database, idempotency, audit, erasure, the six read
endpoints and the expiry-reminders cron). `pnpm academorix gen service
academorix/care/documents` turns it into `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`, `audit-publish.ts`,
`support-recorder.ts`, `erasure.ts`, `api.ts` and `cron.ts`; add `--check` to verify them (exit 1 if
one is stale, missing or edited by hand). These nine files are generated: edit the declaration, never them. The read
handlers are in `queue.ts`, `templates.ts`, `signatures.ts` and `family.ts`, the wire types in `wire.ts`, the shared
helpers in `views.ts`. The `documents-records` subscription is written by hand, with its handler, at the foot of
`records.ts` (a subscription in a generated file is not registered in an `encore test` process). The eight writes (`rejectDocument`,
`attachDocumentFile`, `saveDocumentTemplate`, `sendForSignature`, `signDocument`, `declineSignature`,
`cancelSignatureRequest`, `runExpiryReminders`) and the internal endpoints are written by hand in those files.
