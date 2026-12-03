# documents — agent notes

- people owns document records: write through people's endpoints, mirror here.
- Never edit a signed request or a template version; saving text makes a new version.
- `attachDocumentFile` attaches `document` uploads only (files' `attachFiles` `purposes`); a safety
  record or message attachment is `files_file_was_uploaded_for_something_else`.

## Generated files

- The service is declared in `service.declaration.ts` (literals only; the generator reads it, never runs it).
  `pnpm academorix gen service care/documents` writes `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`,
  `audit-publish.ts`, `support-recorder.ts`, `erasure.ts`, `api.ts` and `cron.ts`; `--check` exits 1
  when one is stale, missing or edited by hand. **Never edit those nine files**: change the declaration and run the command.
- Generated endpoints (the six reads): `documentQueue`, `documentTemplates`, `documentTemplateVersions`,
  `signatureRequests`, `signatureRequest`, `myDocuments`. Their handlers are plain functions in `queue.ts`,
  `templates.ts`, `signatures.ts` and `family.ts`, the wire types are in `wire.ts`, the shared helpers in `views.ts`.
  The order in each generated wrapper is fixed: session, permission, input check or cross-service read (`prepare`),
  connection and transaction, then `finishQueue` for the queue (outside the transaction: the per-row `documents.manage`
  filter and the files service's file info). `myDocuments` awaits `prepareFamily` (safety's relations and care context)
  BEFORE the connection, outside any transaction, and `documentTemplates` is open to `documents.templates.manage` or
  `documents.signatures.send` (the refusal names the first key).
- Cron `documents-expiry-reminders` (endpoint `expiryRemindersDaily` in `reminders.ts`) is generated too. Subscription
  `documents-records` is NOT: it is written by hand with its handler `onDocumentChanged` at the foot of `records.ts`,
  because a subscription in a generated file is not registered in an `encore test` process (the live-publish test
  waits for the delivery).
- Written by hand, listed under `handWritten`, and moved unchanged: the five writes that publish their audit line INSIDE
  the transaction and announce after the replay (`saveDocumentTemplate` in `templates.ts`; `sendForSignature`,
  `signDocument`, `declineSignature`, `cancelSignatureRequest` in `signatures.ts`: an e-signature or a template version
  must not exist without its audit line, and a retry still re-announces); `rejectDocument` and `attachDocumentFile`
  (`queue.ts`: the permission is read from the row and another service's answer between two transactions);
  `runExpiryReminders` and `expiryRemindersDaily` (`reminders.ts`); `pendingSignatureCountsInternal` (`family.ts`);
  the demo endpoints (`demo-data.ts`, `demo-purge.ts`). `order.test.ts` pins the order of the writes.

## Opening a child's document (ACA-3225)

- Staff open a document's file only through `openDocument` (`GET /documents/:documentId/open`, hand-written in
  `open.action.ts`): a reason from the closed list (`checking_upload`, `family_asked`, `other` with a few words;
  `@academorix/domain` `checkDocumentOpen`; the reason word in the query, the Other note in the
  `X-Document-Open-Note` header, percent-encoded, never in the URL, since URLs reach logs), then a signed link (files `ownedFileUrl`: this document's own clean
  file, five minutes), then the family's access-log line (safety `recordDocumentAccess`, built from the closed list
  by `documentOpenLine`; none for the child's own guardian) and `record.viewed` on the audit chain.
  A failed log write fails the call: the link is never returned unlogged.
- Who may: the child's guardians and `documents.manage` at the document's node; anyone else gets `not_found`, as if
  it did not exist. The athlete's own login is not a reader, at any age (the file's readers are the guardians,
  `attachDocumentFile`; the PII table's row for document files).
- The platform flag `documents.openWithReason` (on in development and staging, off in production until its staging
  run) closes the old way round: with it on, files' generic `downloadUrl` refuses a `document` file to a reader
  whose only right is `documents.manage` (`files_document_opens_from_its_record`); the granted readers (the
  guardians) still open it there, and its uploader only until it is attached to a document: a staff uploader opens
  an attached document from its record like any staff member. Only a stored OFF keeps the old route (fails closed).

## PII

| Data                                                                 | Table               | Class    | Notes                                                            |
| -------------------------------------------------------------------- | ------------------- | -------- | ---------------------------------------------------------------- |
| Athlete name, document type / expiry, rejection reason               | `doc_records`       | pii      | read model; the number stays in people (masked)                  |
| Masked number, issue date, uploader / verifier (ids + verifier name) | `doc_records`       | pii      | from `people.document-changed` details; only "•••• 5678" is kept |
| Signer name, typed name, drawn signature path                        | `signatures`        | pii      | immutable evidence                                               |
| Device hint                                                          | `signatures`        | internal | SHA-256 only, never the raw hint                                 |
| Form text                                                            | `template_versions` | public   |                                                                  |
