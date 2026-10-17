# files — agent notes

- Never return a `care-files` URL other than a freshly signed one; never make `care-files` public.
- The one public bucket is `brand-assets` (owner decision 2026-10-11 #2, row 15.31): only a `clean`
  `brand_logo` attached to its academy is copied there (`brand-assets.ts`, from `attachFiles` and the
  scan verdict). Never put any other purpose in it.
- Owner services attach files by id (`attachFiles`) and grant readers; they never read bytes. The one
  exception is `platform/ocr` (ADR 0024): `fileContent` returns a clean file's bytes to it for one
  extraction, only when it names the file's uploader; OCR never stores them.

- A file is downloadable only when `clean`; never mark a file clean without a verdict from a `ScanProvider` (`scan.ts`).

## PII

| Data                 | Table   | Class    | Notes                                                                                |
| -------------------- | ------- | -------- | ------------------------------------------------------------------------------------ |
| File names, uploader | `files` | pii      | the bytes (scans, photos, attachments) are in the bucket and may be special category |
| Readers (user ids)   | `files` | internal |                                                                                      |
| Scan queue           | `scan_queue` | internal | global by design: tenant / file uuids + object key only; no name, uploader or content |
