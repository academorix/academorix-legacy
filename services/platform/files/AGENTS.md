# files — agent notes

- Never return a `care-files` URL other than a freshly signed one; never make `care-files` public.
- The one public bucket is `brand-assets` (owner decision 2026-10-11 #2, row 15.31): only a `clean`
  `brand_logo` attached to its academy is copied there (`brand-assets.ts`, from `attachFiles` and the
  scan verdict). Never put any other purpose in it.
- Owner services attach files by id (`attachFiles`) and grant readers; they never read bytes. The
  exceptions all go through `fileContent` (a clean file's bytes, only when the caller names the
  file's uploader, never stored): `platform/ocr` for one extraction (ADR 0024), `money/commerce`
  forwarding dispute evidence to Stripe Files on submit (row 2.2), and the row 12.25 providers —
  `coaching/development` (a consented photo → stylised avatar) and `coaching/studio` (a reference
  image of an object → prop model; `studio_prop_image` is never a person's photo).

- Image variants (row 2.64, `derive.ts`): after a `clean` verdict, profile photos, academy logos,
  activity images and Studio prop images get WebP copies (256 / 1024 px, EXIF stripped) at
  `<objectKey>/v/<size>`, recorded in `files.variants`; `downloadUrl?variant=` signs one, else the original. Never derive before `clean`;
  removing a file removes its variants. HEIC is decoded to raw pixels first (`heic-decode`, a libheif
  WASM — the prebuilt sharp has no HEVC decoder), so its variants carry no metadata by construction
  and Android / web get WebP.
- SVG (backlog V10, flag `branding.svgLogo`, OFF everywhere): accepted for `brand_logo` only. The
  upload PUT stores the output of `sanitizeSvg` (`svg-sanitize.ts`: strict parse, rebuilt from an
  allow-list), never the bytes sent; `completeUpload` and `deriveFile` both re-check
  `isSanitizedSvg` before the file is scanned or rendered. Never render, publish or serve an SVG
  that fails that check, never add an element or attribute to the allow-lists without a security
  review, and never publish the vector itself to `brand-assets` (only its PNG / WebP copies go
  public). Do not turn the flag on before the review in `README.md` "SVG logos" is signed off.
- A file is downloadable only when `clean`; never mark a file clean without a verdict from a `ScanProvider` (`scan.ts`).
- Match video (`match_video`, video analysis phase 5a, ADR 0041; `video-upload.ts`, `video-storage.ts`):
  only `coaching/video-analysis` asks for the slot (internal `requestVideoUpload` /
  `completeVideoUpload`, as the coach); signed single-use part URLs into the private bucket through
  `LocalFakeVideoStorage` (the S3 seam refuses until the video DPIA is signed). It ends `stored`, never
  `clean`: `downloadUrl` refuses it for everyone, its uploader included; only the worker reads it by
  object key. Its owner purges it after 30 days (`removeOwnedFiles` removes every part).

## PII

| Data                 | Table   | Class    | Notes                                                                                |
| -------------------- | ------- | -------- | ------------------------------------------------------------------------------------ |
| File names, uploader | `files` | pii      | the bytes (scans, photos, attachments) are in the bucket and may be special category |
| Readers (user ids)   | `files` | internal |                                                                                      |
| Match video (raw, children on the pitch) | `files` (`match_video`) + parts `<objectKey>/p/<n>` in `care-files` | special-category risk | never downloadable or public; purged after 30 days by video-analysis; no faces are derived from it |
| Scan queue           | `scan_queue` | internal | global by design: tenant / file uuids + object key only; no name, uploader or content |
| Export files (20.14) | `files` (purpose `export`) + bucket | pii (a pay run's bank file: full IBANs) | made by a queued export as the member who asked; their download only (no permission bypass); removed with the object after one day by the hourly purge; not counted against the plan's storage |
| Export expiry queue  | `export_expiry` | internal | global by design: tenant / file uuids + object key only; no name, uploader or content |
