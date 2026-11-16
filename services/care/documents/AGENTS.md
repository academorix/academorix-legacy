# documents — agent notes

- people owns document records: write through people's endpoints, mirror here.
- Never edit a signed request or a template version; saving text makes a new version.
- `attachDocumentFile` attaches `document` uploads only (files' `attachFiles` `purposes`); a safety
  record or message attachment is `files_file_was_uploaded_for_something_else`.

## PII

| Data                                                                 | Table               | Class    | Notes                                                            |
| -------------------------------------------------------------------- | ------------------- | -------- | ---------------------------------------------------------------- |
| Athlete name, document type / expiry, rejection reason               | `doc_records`       | pii      | read model; the number stays in people (masked)                  |
| Masked number, issue date, uploader / verifier (ids + verifier name) | `doc_records`       | pii      | from `people.document-changed` details; only "•••• 5678" is kept |
| Signer name, typed name, drawn signature path                        | `signatures`        | pii      | immutable evidence                                               |
| Device hint                                                          | `signatures`        | internal | SHA-256 only, never the raw hint                                 |
| Form text                                                            | `template_versions` | public   |                                                                  |
