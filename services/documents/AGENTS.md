# documents — agent notes

- people owns document records: write through people's endpoints, mirror here.
- Never edit a signed request or a template version; saving text makes a new version.

## PII

| Data                                                   | Table               | Class    | Notes                                           |
| ------------------------------------------------------ | ------------------- | -------- | ----------------------------------------------- |
| Athlete name, document type / expiry, rejection reason | `doc_records`       | pii      | read model; the number stays in people (masked) |
| Signer name, typed name, drawn signature path          | `signatures`        | pii      | immutable evidence                              |
| Device hint                                            | `signatures`        | internal | SHA-256 only, never the raw hint                |
| Form text                                              | `template_versions` | public   |                                                 |
