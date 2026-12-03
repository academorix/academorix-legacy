# files — agent notes

- Never return a `care-files` URL other than a freshly signed one; never make `care-files` public.
- `visit_video` / `visit_voice_note` (A13, ACA-878, `visit-answer-purpose.ts`) are an Oversight
  authority's, not a tenant's: never add them to `PURPOSES` (a member's upload). Their limits (30 s
  each), privacy (never public, never a variant, never `downloadUrl`, scanned) and the Oversight copy of
  the limits are pinned by tests; the bytes wait for an owner that is not a tenant.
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
  development goal photos (`academorix/development/goal-photos.ts`) and studio prop images
  (`studio/studio/props.ts`). A new owner does one or the other.
- The one public bucket is `brand-assets` (owner decision 2026-10-11 #2, row 15.31): only a `clean`
  `brand_logo` attached to its academy is copied there (`brand-assets.ts`, from `attachFiles` and the
  scan verdict). Never put any other purpose in it.
- Owner services attach files by id (`attachFiles`) and grant readers; they never read bytes. The
  exceptions all go through `fileContent` (a clean file's bytes, only when the caller names the
  file's uploader, never stored): `platform/ocr` for one extraction (ADR 0024), `pay/commerce`
  forwarding dispute evidence to Stripe Files on submit (row 2.2), and the row 12.25 providers —
  `academorix/development` (a consented photo → stylised avatar) and `studio/studio` (a reference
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
- Staff official photos (`staff_official_photo`, 2026-11-14): sealed like `community_media` — not
  in `mayRead`'s allow list, so `downloadUrl` answers its uploader only; tenancy attaches it to the
  staff record and signs only a derived copy through `ownedFileUrl(s)` (`ownedFileUrl` without a
  variant, or before the copy exists, is `failed_precondition`). Derived like the other photos.
- Player card photos and cut-outs (`card_photo`, ACA-3979): the uploader reads one only until
  development attaches it to the athlete; from then on it is sealed in `mayRead` (not even its
  uploader) and signed only through `ownedFileUrl` by development, which applies its read rule
  (the athlete themself, guardians, assigned coaches, photo consent standing). One owner for good
  (`ONE_OWNER_PURPOSES`): an attached card photo is never attached to another athlete. A photo
  consent withdrawal removes them (`removeOwnedFiles`, development `withdrawCardPhoto`), the
  stylised avatar's source photo included (development attaches it to the athlete before the
  provider call and deletes it right after). A replaced or removed card photo / cut-out is
  removed right after the change (`fileIds`); an owed purge after a re-grant removes every one
  uploaded no later than the withdrawal except the photo set after it (`createdBefore` +
  `keepFileIds`). Both only AND onto the old filter (`ownedFilesFilter`): absent, null or empty,
  every other caller (staff photos, erasure, documents) reads exactly the rows it did before.
- A file is downloadable only when `clean`; never mark a file clean without a verdict from a `ScanProvider` (`scan.ts`).
- Venue recordings (`venue_recording`, the venue recorder ACA-2832; `venue-recording.ts`): only facilities asks for the
  slot (internal `requestRecordingUpload` / `resignRecordingUpload` / `completeRecordingUpload`, as the person who paired
  the recorder: a server-built caller), it owns the slot (`ownerId` = the recording, `vcr_`), parts go into the same
  video storage as a match video (`<tenant uuid>/video/`, the fake until the video DPIA is signed), and the file is sealed
  like a match video: `downloadUrl` and `ownedFileUrl` refuse it for everyone. `purgeVenueRecording` (no caller) removes
  it after 30 days; academy erasure removes it with the rest of the video.
- A session's recording filed as its match video (Cameras 2, ACA-2831; `session-video.ts`, `fmp4-join.ts`): only
  video-analysis asks (internal `fileRecordingsAsMatchVideo` / `fileStreamAsMatchVideo`, as the person who switched
  recording on: a server-built caller) and owns the new `match_video` slot. The copy is made here, server side, in the
  same private video store (`readObject` / `writeObject`: the local fake's parts, or one open-size, create-only resumable
  session in the Doha bucket; the superseded S3 bucket refuses): the recorder's `venue_recording` files of the session
  are joined in recording order into one fragmented MP4 (no decode, no re-encode; a file whose picture settings changed
  ends the join), a stream recording is read once from the provider's own signed download address
  (`streamDownloadAllowed`: Cloudflare Stream's customer host over https, no redirect; the fake's inline body under test
  only). No link to the source or the copy is minted, logged or returned; a failed copy leaves no bytes and no row. The
  sources stay facilities' (purged after 30 days).
- Match video (`match_video`, video analysis phase 5a, ADR 0041; `video-upload.ts`, `video-storage.ts`):
  only `vision/video-analysis` asks for the slot (internal `requestVideoUpload` /
  `completeVideoUpload`, as the coach); signed single-use part URLs into the private bucket through
  `LocalFakeVideoStorage`, or the real store: the private GCS bucket in Qatar (Doha, GCP me-central1)
  through `GcsResumableVideoStorage` (the Doha bucket item below, ADR 0073; the path to use). History
  (superseded by ADR 0073, refused everywhere, kept only in the deletion sweep): `S3MultipartVideoStorage`
  was the private bucket in AWS me-central-1 for 3 GB browser uploads (S3 multipart, presigned UploadPart
  links for 60 minutes, resumable by object key with no database column, the server completes with the
  ETags it lists; no SDK: `s3-multipart.ts` over `lib/sigv4.ts`). `videoStorage()` is async and picks by
  the global flag `video.storage.provider` (`fake` everywhere). **The S3 bucket stays closed:** every method except deletion (`remove`, `removeTenantObjects`: bucket and keys only, so closing the switch never traps video) refuses
  with `files_video_storage_not_configured` unless the global flag `video.privacy.assessmentSigned` is
  on (an operator sets it only after the owner has signed `apps/academorix/docs/src/internal/policies/dpia-video-analysis.md`; off
  in every environment), the environment has its bucket (`VIDEO_BUCKET_BY_ENV_NAME` in
  `video-bucket.ts`, empty until infrastructure fills it, region fixed `me-central-1`) and both
  secrets exist (`VideoBucketAwsAccessKeyId` / `VideoBucketAwsSecretAccessKey`, read through
  `readAppSecret`). `s3` with the privacy flag off refuses; it never falls back to the fake. Never turn
  any of these on from code, a test or a seed; the steps are `apps/academorix/docs/src/internal/runbooks/video-storage.md`. Part size
  comes from the storage (`storage.partSizeFor(size)`, never `FAKE_PART_BYTES` at a call site) and so does
  the link lifetime (`createUpload` returns `ttlSeconds`; `expiresAt` follows it). The GPU worker's read is
  `storage.readUrls` (one presigned GET of the whole object for S3), tenant erasure sweeps
  `<tenant uuid>/video/` and `<tenant uuid>/skills/` through `removeTenantObjects`. Tests run the real class
  over `fake-s3.ts` (an in-memory S3 that checks every SigV4 signature) with a made-up bucket and fake keys
  (`setVideoStorageForTests`), never real ones. It ends `stored`, never
  `clean`: `downloadUrl` refuses it for everyone, its uploader included; only the worker reads it by
  object key. Its owner purges it after 30 days (`removeOwnedFiles` removes every part).
- The Doha bucket (ADR 0073; `gcs-video.ts`, `video.storage.provider` = `gcs`, the path to use; S3 above is
  superseded, refused everywhere and kept only in the deletion sweep): `GcsResumableVideoStorage` hands
  the uploader ONE GCS resumable session for the server-built key (`<tenant uuid>/(video|skills)/<file uuid>`,
  checked against the caller's academy), size and type pinned, create only (`ifGenerationMatch=0`); the
  session URI is a bearer credential: return it in the `sensitive` response only, never log, store, cache
  or put it in an error. Reads are V4 signed GET URLs (7 days at most) signed through IAM `signBlob`;
  access is the runtime service account from the metadata server: no key, no secret. Same gates as S3
  (privacy flag, bucket mapped in `VIDEO_GCS_BUCKET_BY_ENV_NAME`) plus GCP only, and the bucket must be
  me-central1 twice over: the map is validated at load (`checkGcsVideoBuckets`) and GCS's own location
  answer is checked before first use. Deletion needs bucket + identity only. `withRealBucketDeletion`
  and `removeFromVideoBucket` reach every store (fake, s3, gcs) whichever the flag picks. Pure tests
  (`gcs-video.test.ts`, plain vitest over `fake-gcs.ts`) never touch the network.
- Highlight clips and reels (`highlight_clip`, `highlight_reel`, video.highlights): `storeGenerated` by
  `vision/video-analysis` only (MP4, 40 MB at most), owned by the reel. `downloadUrl` refuses them
  for everyone (sealed, like `match_video`); they are signed only through `ownedFileUrl` after
  video-analysis has checked the coach / family and the consent of everyone left visible. Removed with
  `removeOwnedFiles` on rejection, consent withdrawal and the season's end.
- Trial clips (`trial_clip`, video.trialDay): `storeGenerated` by `vision/video-analysis` only (MP4),
  owned by a trial assessment; sealed like the highlight slots (signed only through `ownedFileUrl`).
  A trial session's raw video uses the `match_video` slot with a `vts_` owner (`requestVideoUpload`,
  `completeVideoUpload`, `purgeMatchVideo` accept a match or a trial session).

- Media library (ACA-893, `media-library.ts`): lists ONLY `community_media`, `goal_photo` and
  `staff_official_photo` files that are attached, clean and derived, and only while the owner
  service's consent check says yes (`communityMediaShown`, `goalPhotosShown`,
  `staffPhotosShown`; a failed check shows nothing of that purpose). `media.manage` (owner /
  admin) only. Signs the 256 / 1024 px derived copies, never an original, never `brand-assets`.
  A take-down (`takeDownMedia`, or `takeDownOwnedMedia` from an owner on a family's consent
  withdrawal) sets `hidden_at` at once — `mayRead`, `ownedFileUrl(s)`, `fileContent` and
  `attachFiles` then answer nobody — audits `file.taken_down` (actor, reason, file id; never a
  name) and records the objects in `object_cleanup` (`media_takedown`) due after
  `files.media.takedownDays` (default 30). `copyLibraryMedia` copies the derived WebP into a
  `community_media` or `activity_attachment` slot for the caller with `media_source_id`, so a
  take-down of the source reaches the copy. Never add a purpose to the library without a ruling.
  Showcase's uses reach families (ACA-683 promotion #8b): `showcaseLibrary` leaves out a staff
  photo whose staff member has not acknowledged the photo notice line (tenancy's
  `staffPhotosShown` with `forFamilies`), `libraryMediaShown` names it in `noticePending` (kept in
  `items` so Showcase's take-down sweep never reads the wait as a take-down) and
  `libraryMediaContent` refuses its bytes.
- Staff photo notice holds (ACA-683 promotion #8c, ACA-2964 / ACA-2965; `notice-hold.ts` pure,
  `notice-holds.ts`; platform flag `staffPhoto.hideUnacknowledgedPublished`, OFF everywhere until
  the adversarial verify passes). `copyLibraryMedia` refuses
  (`files_media_staff_photo_notice_pending`) a copy into any family-visible slot (every target not
  in `STAFF_ONLY_USE_TARGETS`, today `community_media`) while the staff photo it carries (the item
  or the original its copy chain starts at) waits for the notice acknowledgement, the chain is
  unknown, or a link is held; an unreadable flag counts as on. Copies already made are HELD
  (`notice_held_at`): every signing route treats a held file like a hidden one, the Showcase reads
  treat it as waiting, but it is never deleted (no cleanup) and the 5-minute sweep
  (`files-notice-hold-sweep`) releases it by itself after the acknowledgement or with the flag off.
  Showcase holds its published outputs' community copies through `noticeHoldShowcaseOutputs` (the
  output files themselves never). Audited `file.notice_held` / `file.notice_restored`, file ids
  only. A sweep never changes a hold on an answer it didn't get (flag store or tenancy down).
- Hold by source photo state (ACA-683 promotion #8d, d2; same flag, same sweep). Each copy records
  the staff photo it carries per SOURCE PHOTO id (`staff_photo_source_id`, migration 16): at copy
  time, and by the sweep for older copies (a copy whose chain already broke is matched by its
  bytes in `staff_photo_hashes`), so a deleted link never loses it. The sweep holds a
  family-visible copy while its source photo is not cleared for families (`sourceHoldReason`:
  `notice_pending`, `not_current` = replaced / rejected / staff member left, `source_gone` =
  withdrawn / removed, its file row gone) and restores it only when tenancy answers it cleared
  again (an acknowledgement, a return within the leaver window); a gone photo's copies stay held.
  `copyLibraryMedia` refuses on the same state. The hold audit carries the value-free `reason`.
  `ownedFileUrls` answers notice-held files in `held` (ids only), so community's image check
  waits on the hold instead of failing it as "not ready".
- Staff photo content match (ACA-683 promotion #8d, d1; `staff-photo-hash.ts` pure,
  `staff-photo-hashes.ts`; the same flag, OFF everywhere until the adversarial verify passes).
  Every upload into a slot families or the public see (`hashCheckedUpload`: every image purpose
  not in `UNCHECKED_UPLOAD_PURPOSES`, which lists the staff photo slot, staff / finance / support /
  review files, Activity attachments, assistant attachments and the safety records) is hashed from
  its stored bytes after `completeUpload` left `pending` (and on the reuse path from the bytes in
  hand): SHA-256 of the DECODED pixels (sharp for JPEG / PNG / WebP / GIF first frame / AVIF /
  TIFF, no orientation applied, ICC ignored, 8-bit sRGB + alpha; `heic-decode` for HEIC / HEIF;
  SVG never; an undecodable image by its byte hash). A match with a staff photo that is not shown
  and acknowledged (pending, waiting, withdrawn, replaced, rejected, purged, not attached, staff
  member left, or an unknown state) is refused with `files_upload_matches_staff_photo`: the row,
  its scan entry and its object go, audited `file.staff_photo_match_refused` (file ids only).
  Staff photo hashes live in `staff_photo_hashes` (original + each derived width, recorded at
  upload, copy and derive; they outlive the file so a withdrawn photo keeps matching, never the
  person: see d5 below) and are
  backfilled by `files-staff-photo-hash-backfill` (15 minutes) and on demand before each check.
  Exact only: a crop, resize or lossy re-encode passes (perceptual hashing is a phase-2 item); no
  face detection or recognition.
- Adversarial verify fixes (ACA-683 #8d d3). The decoder is chosen by the bytes (`ftyp` brand),
  never the declared type alone (a PNG declared as HEIC is still compared by its pixels). Every
  decoded form of an upload is compared (`decodedImageForms`): the stored pixels, the pixels with
  the EXIF orientation applied (a stripper that bakes the rotation in), and each further frame of
  an animation (up to `MAX_FRAMES`); a staff photo original with an orientation tag also keeps its
  oriented form (`staff_photo_hashes` variant `oriented`, byte hash ''). `copyLibraryMedia` into a
  family-visible slot compares the bytes the copy would carry the same way
  (`refuseStaffPhotoCopy`: `files_upload_matches_staff_photo`, audited with the library item's id
  and the matched staff photo ids only), so a library item whose chain says nothing (uploaded
  before it was a staff photo, or the same picture cleared on another staff record) can't carry a
  staff photo that is not cleared.
- Flag off = no processing (ACA-683 #8d d4, CTO ruling 0 + option (b)). Nothing about a staff
  photo's bytes is read, decoded, hashed or stored unless `staffPhoto.hideUnacknowledgedPublished`
  is ON (`hashRecordingAllowed`; unreadable counts as off for recording): the backfill cron reads
  the flag first and per academy and returns before any read or write; `completeUpload`, the reuse
  path, the cross-academy copy and derive's 256 / 1024 px widths (oriented rows included) go
  through `noteStaffPhotoHash` / `staffPhotoUploadGate`, which read the flag before downloading or
  decoding; `files.staff_photo_source_id` is written neither by `copyLibraryMedia` nor by the
  notice sweep (`sourcesToRecord`) with the flag off. When it turns on, the backfill covers the
  photos that exist then; one withdrawn or deleted while it was off can't be matched (ACA-2993
  item 15). Files migrations 15 and 16 stay (an empty table and a null column are inert). Any new
  path that hashes a staff photo or writes a source id reads the flag first.
- Hashes follow the person (ACA-683 #8d d5; DPIA draft `dpia-staff-photo-hashes` section 3). A
  staff photo hash can single out one person's photo, so it is personal data. Each row carries
  the staff record it belongs to (`staff_id`, migration 17): linked by `attachFiles` (uploads are
  hashed before the attach), by a width hashed after the attach, and by the backfill cron from
  `files.owner_id`; linking is recording, so only with the flag on. `removeStaffPhotoHashes`
  (`staff-photo-hash-removal.ts`, internal, tenant from AuthData, idempotent) is called by
  tenancy's purge `finish()` after `removeOwnedFiles` succeeded: the 30-day leaver purge, a late
  return (`clearIfDue`) and the account erasure; a failure keeps the photo row and is retried like
  a failed file deletion. In order (`removeStaffPhotoHashRows`, pure in
  `staff-photo-hash-retention.ts`): only rows whose file row is GONE (a live photo, e.g. one
  uploaded during the purge, keeps its rows); the person's family-visible library copies are found
  first (by `staff_photo_source_id` and by byte hash) and kept as they are: deleting held copies
  waits for the owner and the DPO (ACA-2995), nothing new is written about them; each person's
  removal is audited `file.staff_photo_hashes_removed` (target the staff record; counts only:
  rows, photos, held copies kept, unheld copies; never a copy id, a hash or a name) before the
  delete, under a key stable across retries; then the rows go. The backfill cron also deletes
  rows with no staff id whose file is gone after `ORPHAN_HASH_DAYS` (1 day: uploads never
  attached), audited `file.staff_photo_hash_orphans_removed` (counts only). Deletion runs with
  the flag OFF too (deleting personal data needs no flag); withdrawal alone keeps the hashes (the
  store's purpose). Deploy files before (or with) tenancy: tenancy's purge calls the endpoint.
- The flag is PER ACADEMY (ACA-683 #8d d4b, CTO 1 Dec): every gated path (the backfill, upload,
  copy, widths, oriented rows, `staff_photo_source_id`, the d1 to d3 refusals and the notice holds)
  reads it for THAT academy through `config.academyCapabilityFlag` (`matchFlagOn(tenantId)`,
  `noticeHideOn(tenantId)`; the crons once per academy). OFF at either level is OFF: a stored
  global OFF is a kill switch no academy ON overrides, an academy's stored OFF beats a global ON;
  an operator turns it on for a pilot academy first. Never `platformCapabilityFlag` for it (config
  refuses a per-academy key there).
- Care-files writes refused without a scanner (ACA-3142, CTO ruling 2 Dec): every write of new
  content into `care-files` passes `careUploadGate` (`scan.action.ts`; the decision is pure in
  `functions/care-upload-gate.function.ts`): `requestUpload` (and the reuse copy inside it),
  `PUT /file-uploads`, `completeUpload` (a pending row is removed), `storeGenerated` and every
  generated or video-job output store, `copyStaffPhoto`, and the media library / Showcase copies
  (those ask the flag only, never the scanner, as before). It refuses with
  `files_scanning_unavailable` when no scanner is configured here (ACA-2192) or when the platform
  flag `files.careFiles.requireScanner` is ON. On a self-hosted environment
  (`ACADEMORIX_SELFHOST=1` set by the self-host compose file, OR an Encore environment name that is
  exactly `production-selfhost` or `staging-selfhost`, the shared `isSelfhostEnvName` in
  `@academorix/domain`, never a pattern, so a lookalike such as `selfhost-dev` is not one; both
  signals kept, ACA-3137, ACA-3973) the self-host guard holds on top, so it never depends
  on a runbook step (CTO ruling 2 Dec, flag-off fails closed): a production self-host (production
  as `#lib/seed/policy` `isProduction` decides it: `production-selfhost` is) refuses with the flag
  OFF (`selfhost_requires_scanner`) or unreadable (`flag_unreadable_selfhost`), i.e. it behaves as
  scanner-required whatever the flag says; a staging self-host does the same unless its `.env`
  sets `ACADEMORIX_ALLOW_CARE_UPLOADS_WITHOUT_SCANNER=staging` exactly, which makes it follow the
  flag (OFF open, ON refused, unreadable refused); production ignores that variable and logs that
  it did. Encore Cloud is unchanged: a flag read that fails (or a catalogue-only answer) is open
  there, where the scanner gate already fails closed. `uploadsAvailable` answers the same gate.
  At boot on a self-host, `scheduleCareFilesBootCheck` reads the flag (10 s / 30 s / 60 s) and logs
  an ERROR naming the flag (`files_care_selfhost_flag_off` / `_flag_unreadable`) when it is OFF or
  unreadable; it never stops the process (one process runs every service on a self-host). The
  flag is OFF by default in every environment. Refusals log `files_care_uploads_refused` with the
  reason (an error naming the flag when the guard refused). Not gated: server-made objects that are not
  new content (image variants, erasure certificates and tombstones, brand-asset copies) and the
  video job output links (`video-job-files.action.ts`; an output becomes a file only through the
  gated generated-file store, and a gate there would close an import cycle through
  `object-cleanup.action.ts`).

## PII

| Data                 | Table   | Class    | Notes                                                                                |
| -------------------- | ------- | -------- | ------------------------------------------------------------------------------------ |
| File names, uploader | `files` | pii      | the bytes (scans, photos, attachments) are in the bucket and may be special category |
| Readers (user ids)   | `files` | internal |                                                                                      |
| Staff official photo (one adult staff member's face) | files (staff_official_photo) | pii | owner = the tenancy staff record; never downloadable except by its uploader; deleted on rejection, replacement, 30 days after leaving, erasure |
| Match video (raw, children on the pitch; also a session's recording filed as its match video, ACA-2831: the recorder's files joined, or a stream recording copied from the provider, server side) | `files` (`match_video`) + parts `<objectKey>/p/<n>` in `care-files` (local fake) or one object `<tenant uuid>/video/<file uuid>` stored in the private Qatar (Doha) GCS store (GCP me-central1, ADR 0073; closed until the privacy assessment is signed). Processing uses a temporary copy in Doha, or on the EU GPU job (europe-west4) with the owner's assessments, deleted when the run ends. History: the AWS S3 bucket in me-central-1 (ADR 0045) is superseded and refused | special-category risk | never downloadable or public; purged after 30 days by video-analysis; no faces are derived from it |
| Face-blurred copy of a match / trial / skills video (no audio; ADR 0073 phase B) and job outputs | the Doha GCS store's `derived/<tenant uuid>/<job uuid>/<attempt>/` (`blurred.mp4`, `result.json`, clip MP4s), written only through create-only signed PUTs (`video-job-files.ts`); `care-files` `<tenant uuid>/video-jobs/` with the local fake | special-category risk | the GPU job's only input (one 15-minute signed GET, `videoJobDerivedInputUrl`, key built from the blur job's ids, never a `raw/` key); a copy lives 20 hours then video-analysis removes it (2-day lifecycle on `derived/`); swept with the academy |
| Highlight clips / reels (blurred, no audio) | `files` (`highlight_clip`, `highlight_reel`) | special-category risk | one featured child; everyone else blurred; signed only through video-analysis; deleted on withdrawal and at the season's end |
| Trial clips (blurred, no audio, one trialist) | `files` (`trial_clip`) | special-category risk | owned by a video-analysis trial assessment; signed only through video-analysis for `registrations.review` staff while the trialist's consent stands; deleted at the trial's retention date or on withdrawal |
| Match tracking file (every track's position per analysed frame, Parquet; children on the pitch; ADR 0080) | `files` (`video_tracking`, owner = the match), private bucket | special-category risk (children's positions) | copied from a remote match job's outputs by video-analysis (`storeVideoJobOutput`: Parquet only, ≤ 128 MB); sealed: never downloadable or owned-URL signed, the uploader included; the only reader is the Doha CPU job's tracking work (`videoJobTrackingInputUrl`, 15 minutes, clean file of that match only); strict removal; deleted with the raw video (30 days), the match, a rewrite after a consent withdrawal (fail closed: the whole file when a rewrite can't finish) and the academy |
| Skills challenge clip (raw, one player, up to 60 s, filmed at home or at training) | `files` (`skill_clip`) + parts `<objectKey>/p/<n>` in `care-files` | special-category risk | never downloadable or public (the recorder included); purged by video-analysis after the academy's retention (≤ 30 days after scoring), on deletion or on a video analysis consent withdrawal; only body keypoints and the ball are derived, never a face |
| A coach's spoken note on a match (ACA-1430; a voice recording ≤ 5 min / ≤ 5 MB that may name a child) | `files` (`match_note`), private bucket | special-category risk | audio only (the voice-note types); owned by one video-analysis match for good; never downloadable by the generic route (its recorder included, who can poll its status); signed only through video-analysis (`ownedFileUrl`) for the team's coaches and the staff who may open the match, behind `video.matchNote`; deleted with the match or when the coach records again |
| Media library take-downs (ACA-893) | `files` (`hidden_at`, `media_source_id`) + audit `file.taken_down` | internal | ids and times only; the reason a member typed lives in the audit log, never a file name; the objects are deleted after the retention window |
| Staff photo notice holds (ACA-683 #8c, #8d d2) | `files` (`notice_held_at`, `staff_photo_source_id`) + audit `file.notice_held` / `file.notice_restored` | internal | ids and times only (the held file, the staff photo or output file it carries); never a name; nothing deleted |
| Staff photo content hashes (ACA-683 #8d, d5) | `staff_photo_hashes` (RLS ENABLE + FORCE) + audits `file.staff_photo_match_refused`, `file.staff_photo_hashes_removed`, `file.staff_photo_hash_orphans_removed` | pii (derived from one staff member's photo; can single out that photo; no face template) | a file id, a width word, two SHA-256 hashes (decoded pixels, bytes) and the staff record id (`staff_id`, migration 17) per staff photo image; no name, person or user id, never the image; server only (files), never sent to a client or another service; kept after a withdrawn / replaced / rejected photo's file is deleted while the person is staff or inside the 30-day leaver window; deleted with the person at the leaver purge (day 30), a late return and the account erasure (`removeStaffPhotoHashes`), rows of uploads never attached 1 day after their file is gone, everything with the academy; recorded only with `staffPhoto.hideUnacknowledgedPublished` on, deleted whatever it says; audits carry file ids (refusal) or counts (removal), never a hash |
| Scan queue           | `scan_queue` | internal | global by design: tenant / file uuids + object key only; no name, uploader or content |
| Export files (20.14) | `files` (purpose `export`) + bucket | pii (a pay run's bank file: full IBANs) | made by a queued export as the member who asked; their download only (no permission bypass); removed with the object after one day by the hourly purge; not counted against the plan's storage |
| Export expiry queue  | `export_expiry` | internal | global by design: tenant / file uuids + object key only; no name, uploader or content |
| Website pictures (photos the academy puts on its public site, which may show children) | `files` (purpose `site_image`, owner `site`), private bucket; EXIF-free widths 480 / 960 / 1600 only | special-category risk (children) | owned by marketing (`site_images`); served only through `GET /sites/image` (302 to a signed URL) and the sites Worker's same-origin `/~img/`; public only while every tagged athlete's photo answers and Consent Centre Photo are yes; on withdrawal the page stops drawing it at once (a copy cached by the Worker or a browser can show for up to 5 minutes), the file is deleted when the owners confirm; deleted 30 days after no document uses it |
| Website downloads (a PDF the academy publishes, like a camp timetable) | `files` (purpose `site_download`, owner `site`), private bucket | public (a document the academy chose to publish) | PDF only, ≤ 10 MB, scan-gated; signed only through `GET /sites/download/:key` (302, a few minutes); deleted 30 days after no document uses it; the file name is the academy's own words |
| Assistant attachments (an image or PDF a member attaches to one AI chat question; may show or name a child) | `files` (purpose `assistant_attachment`), private bucket; `export_expiry` entry | personal (may be special category; refused when it matches a care-service or special-category file) | the uploader only (`downloadUrl`); the AI engine gets a two-minute signed URL per model step through `assistantAttachmentUrls`, as the uploader, never stored, logged or audited; removed with its object a day after upload |
| Object cleanup queue (C-12) | `object_cleanup` | internal | global by design: bucket, object key, tenant uuid, a reason word, attempts and an error class name; no name, uploader or content; the hourly `files-object-cleanup` sweep retries the deletion with backoff and audits `file.object_cleanup_stuck` once at the platform's `files.cleanup.stuckAttempts` (Ops setting, default 5; key and attempts only); runbook `apps/academorix/docs/src/internal/runbooks/file-cleanup.md`; deleted with the academy by tenant erasure after its objects are confirmed gone |

- Assistant attachments (`assistant_attachment`, ACA-1513; `assistant-attachment.ts`): JPEG, PNG,
  WebP or PDF only (no HEIC: the model can't read it), the document slot's 10 MB, never reused from
  an earlier upload (M11) and never attached to a record. `completeUpload` keeps the server's own
  SHA-256 of the stored bytes (and checks a PDF's magic), so a copy of a care-service or
  special-category file (`CARE_SERVICE_FILE_PURPOSES` / `SPECIAL_CATEGORY_FILE_PURPOSES` in
  `@academorix/domain`) is recognised and refused. Two internal reads only, both as the caller and
  both re-running `assistantAttachmentVerdict`: `assistantAttachmentCheck` (the assistant: a verdict
  per file, never a URL) and `assistantAttachmentUrls` (the AI engine, one model step: a two-minute
  signed URL per file; any refusal refuses all). Never log, audit or store those URLs, and never add
  another caller. Removed a day after upload through the export purge queue (`export_expiry`,
  `ASSISTANT_ATTACHMENT_TTL_MS`).
- Demo wipes and objects (C-12 step 4): `purgeAll` and `purgeSample` (non-production) delete rows only and leave their objects in the buckets, by design; the review academy's refresh (`purgeReviewTenant`, the one purge production runs) does not: it records the tenant's object keys in `object_cleanup` (`review_purge`) before its rows go and removes the objects after, and a failed removal is left to the hourly sweep.
