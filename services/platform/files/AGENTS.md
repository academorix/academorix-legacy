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

| Data                 | Table   | Class    | Notes                                                                                |
| -------------------- | ------- | -------- | ------------------------------------------------------------------------------------ |
| File names, uploader | `files` | pii      | the bytes (scans, photos, attachments) are in the bucket and may be special category |
| Readers (user ids)   | `files` | internal |                                                                                      |
| Match video (raw, children on the pitch) | `files` (`match_video`) + parts `<objectKey>/p/<n>` in `care-files` | special-category risk | never downloadable or public; purged after 30 days by video-analysis; no faces are derived from it |
| Highlight clips / reels (blurred, no audio) | `files` (`highlight_clip`, `highlight_reel`) | special-category risk | one featured child; everyone else blurred; signed only through video-analysis; deleted on withdrawal and at the season's end |
| Trial clips (blurred, no audio, one trialist) | `files` (`trial_clip`) | special-category risk | owned by a video-analysis trial assessment; signed only through video-analysis for `registrations.review` staff while the trialist's consent stands; deleted at the trial's retention date or on withdrawal |
| Scan queue           | `scan_queue` | internal | global by design: tenant / file uuids + object key only; no name, uploader or content |
