# documents — agent notes

- people owns document records: write through people's endpoints, mirror here.
- Never edit a signed request or a template version; saving text makes a new version.
- The signed PDF is rebuilt on demand and never stored; it is rendered from the immutable signature + the version it was sent with, so keep both append-only.

## PII

| Data                                                                 | Table               | Class    | Notes                                                            |
| -------------------------------------------------------------------- | ------------------- | -------- | ---------------------------------------------------------------- |
| Athlete name, document type / expiry, rejection reason               | `doc_records`       | pii      | read model; the number stays in people (masked)                  |
| Masked number, issue date, uploader / verifier (ids + verifier name) | `doc_records`       | pii      | from `people.document-changed` details; only "•••• 5678" is kept |
| Signer name, typed name, drawn signature path                        | `signatures`        | pii      | immutable evidence                                               |
| Device hint                                                          | `signatures`        | internal | SHA-256 only, never the raw hint                                 |
| Signed-form PDF (athlete name, signer, typed name, drawn stroke)     | none (in memory)    | pii      | rebuilt per `signedFormPdf` request for the signer / staff; never stored, logged or put in audit |
| Form text                                                            | `template_versions` | public   |                                                                  |
