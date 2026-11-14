# files — agent notes

- Never return a `care-files` URL other than a freshly signed one; never make `care-files` public.
- Safety records (`SAFETY_UPLOAD_PURPOSES` in `api.ts`: `pickup_photo`, `incident_attachment`,
  `safeguarding_evidence`, `medical_media`; owner rule: child safety is never metered or locked by
  billing) may go past a full storage allowance by at most `SAFETY_STORAGE_MARGIN_BYTES` (1 GB per
  academy, on the whole stored total; `assertRoomFor`), then get the normal storage error. While
  the academy is read-only `requestUpload` / `completeUpload` (tagged `safety-always`) accept them
  and refuse every other purpose with the read-only error, as before. Their bytes count toward the
  allowance. A write-scoped academy API key and a support session acting as a member get the same
  reach as that person while read-only.
- Suspended academy: `fileStatus` answers only for a safety record's file (`SAFETY_UPLOAD_PURPOSES`);
  any other file answers `academy_suspended`.
- `attachFiles` takes `purposes`: messaging passes `["message"]`, documents `["document"]`; any
  other purpose is `files_file_was_uploaded_for_something_else`. Owners that omit it check the purpose
  themselves through `fileInfo` before attaching: safety (`ownUploads` for incident attachments and
  safeguarding evidence; pickup photos), medical injury media, community posts (`api-posts.ts`),
  commerce dispute evidence and case attachments, finance receipts, documents and staff documents,
  tenancy entity documents and profile photos, activity attachments, player-card photos,
  development goal photos (`coaching/development/goal-photos.ts`) and studio prop images
  (`coaching/studio/props.ts`). A new owner does one or the other.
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
- Highlight clips and reels (`highlight_clip`, `highlight_reel`, video.highlights): `storeGenerated` by
  `coaching/video-analysis` only (MP4, 40 MB at most), owned by the reel. `downloadUrl` refuses them
  for everyone (sealed, like `match_video`); they are signed only through `ownedFileUrl` after
  video-analysis has checked the coach / family and the consent of everyone left visible. Removed with
  `removeOwnedFiles` on rejection, consent withdrawal and the season's end.
- Trial clips (`trial_clip`, video.trialDay): `storeGenerated` by `coaching/video-analysis` only (MP4),
  owned by a trial assessment; sealed like the highlight slots (signed only through `ownedFileUrl`).
  A trial session's raw video uses the `match_video` slot with a `vts_` owner (`requestVideoUpload`,
  `completeVideoUpload`, `purgeMatchVideo` accept a match or a trial session).

## PII

| Data                                                                               | Table                                                               | Class                                   | Notes                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| File names, uploader                                                               | `files`                                                             | pii                                     | the bytes (scans, photos, attachments) are in the bucket and may be special category                                                                                                                                                                      |
| Readers (user ids)                                                                 | `files`                                                             | internal                                |                                                                                                                                                                                                                                                           |
| Match video (raw, children on the pitch)                                           | `files` (`match_video`) + parts `<objectKey>/p/<n>` in `care-files` | special-category risk                   | never downloadable or public; purged after 30 days by video-analysis; no faces are derived from it                                                                                                                                                        |
| Highlight clips / reels (blurred, no audio)                                        | `files` (`highlight_clip`, `highlight_reel`)                        | special-category risk                   | one featured child; everyone else blurred; signed only through video-analysis; deleted on withdrawal and at the season's end                                                                                                                              |
| Trial clips (blurred, no audio, one trialist)                                      | `files` (`trial_clip`)                                              | special-category risk                   | owned by a video-analysis trial assessment; signed only through video-analysis for `registrations.review` staff while the trialist's consent stands; deleted at the trial's retention date or on withdrawal                                               |
| Skills challenge clip (raw, one player, up to 60 s, filmed at home or at training) | `files` (`skill_clip`) + parts `<objectKey>/p/<n>` in `care-files`  | special-category risk                   | never downloadable or public (the recorder included); purged by video-analysis after the academy's retention (≤ 30 days after scoring), on deletion or on a video analysis consent withdrawal; only body keypoints and the ball are derived, never a face |
| Scan queue                                                                         | `scan_queue`                                                        | internal                                | global by design: tenant / file uuids + object key only; no name, uploader or content                                                                                                                                                                     |
| Export files (20.14)                                                               | `files` (purpose `export`) + bucket                                 | pii (a pay run's bank file: full IBANs) | made by a queued export as the member who asked; their download only (no permission bypass); removed with the object after one day by the hourly purge; not counted against the plan's storage                                                            |
| Export expiry queue                                                                | `export_expiry`                                                     | internal                                | global by design: tenant / file uuids + object key only; no name, uploader or content                                                                                                                                                                     |
