# files — agent notes

- Never return a bucket URL other than a freshly signed one; never make the bucket public.
- Owner services attach files by id (`attachFiles`) and grant readers; they never read bytes.

## PII

| Data                 | Table   | Class    | Notes                                                                                |
| -------------------- | ------- | -------- | ------------------------------------------------------------------------------------ |
| File names, uploader | `files` | pii      | the bytes (scans, photos, attachments) are in the bucket and may be special category |
| Readers (user ids)   | `files` | internal |                                                                                      |
