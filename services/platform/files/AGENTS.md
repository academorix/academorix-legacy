# files — agent notes

- Never return a `care-files` URL other than a freshly signed one; never make `care-files` public.
- The one public bucket is `brand-assets` (owner decision 2026-10-11 #2, row 15.31): only a `clean`
  `brand_logo` attached to its academy is copied there (`brand-assets.ts`, from `attachFiles` and the
  scan verdict). Never put any other purpose in it.
- Owner services attach files by id (`attachFiles`) and grant readers; they never read bytes. Two
  exceptions, both through `fileContent` (a clean file's bytes, only when the caller names the
  file's uploader, never stored): `platform/ocr` for one extraction (ADR 0024), and
  `money/commerce` forwarding a dispute's evidence files to Stripe Files on submit (row 2.2).

- Image variants (row 2.64, `derive.ts`): after a `clean` verdict, profile photos, academy logos and
  activity images get WebP copies (256 / 1024 px, EXIF stripped) at `<objectKey>/v/<size>`, recorded in
  `files.variants`; `downloadUrl?variant=` signs one, else the original. Never derive before `clean`;
  removing a file removes its variants. HEIC isn't decoded yet (prebuilt sharp has no HEVC): it keeps
  serving the original.
- A file is downloadable only when `clean`; never mark a file clean without a verdict from a `ScanProvider` (`scan.ts`).

## PII

| Data                 | Table   | Class    | Notes                                                                                |
| -------------------- | ------- | -------- | ------------------------------------------------------------------------------------ |
| File names, uploader | `files` | pii      | the bytes (scans, photos, attachments) are in the bucket and may be special category |
| Readers (user ids)   | `files` | internal |                                                                                      |
| Scan queue           | `scan_queue` | internal | global by design: tenant / file uuids + object key only; no name, uploader or content |
