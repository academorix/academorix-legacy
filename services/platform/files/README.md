# files

Uploads / downloads for the care services through a **private Encore object-storage bucket**
(`care-files`, `public: false`, provisioned in the app's region). Nothing is ever public.

| Endpoint                                    | Method | Path                      | Notes                                                                                                         |
| ------------------------------------------- | ------ | ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `requestUpload`                             | POST   | `/files/uploads`          | type (PDF / JPEG / PNG / HEIC / WebP) + size (≤ 10 MB) checked first; returns a single-use upload URL on our API (15 min)       |
| `uploadContent`                             | PUT    | `/file-uploads/:token`    | **public by design**: the single-use token from `requestUpload` is the authorisation; bytes must match the declared type + size; writes to the bucket (the bucket has no browser CORS, so clients never PUT to it) |
| `completeUpload`                            | PUT    | `/files/:fileId/complete` | uploader only; the object must exist with the declared size; → `scanning` + `file-uploaded`                   |
| `downloadUrl`                               | GET    | `/files/:fileId/download` | clean files only; uploader, granted readers, or `documents.manage` for document files; signed GET URL (5 min); `?variant=256\|1024` signs a derived WebP when one exists |
| `attachFiles` / `grantReaders` / `fileInfo` | POST   | `/internal/files/*`       | owner services (messaging, documents)                                                                         |

**Virus scan** (`scan.ts`, ADR `docs/adr/0004-malware-scanning-guardduty.md`): a completed upload is
`scanning` and queued in `scan_queue`; it is not downloadable or attachable until a verdict.

- `local` provider (`encore run` / `encore test`): reads the object; the EICAR test string ⇒ `infected`, else `clean`.
- `guardduty` provider (staging / production): `care-files` is Encore-managed, so the object is copied
  (`s3.ts`, SigV4 over fetch, no SDK) to the scan-staging bucket GuardDuty Malware Protection for S3
  protects (`academorix-scan-staging` / `academorix-scan-prod`, eu-west-1). The sweeper reads the copy's
  `GuardDutyMalwareScanStatus` tag: `NO_THREATS_FOUND` ⇒ `clean`, `THREATS_FOUND` ⇒ `infected`,
  `UNSUPPORTED` ⇒ `unscannable`; `ACCESS_DENIED` / `FAILED` ⇒ copy dropped and sent again. Every verdict
  deletes the copy.
- `infected` / `unscannable` are quarantined: object removed, `file.quarantined` audited,
  `file-quarantined` v1 → notifications tells the uploader and the `audit.view` holders.
- `files-scan-sweep` (every minute) asks the provider again for each queued file and logs
  `virus-scan verdict overdue` (error, once per file) after 15 minutes.
- Not configured (`ScanAwsAccessKeyId` / `ScanAwsSecretAccessKey` unset): nothing is marked clean; files
  stay `scanning`, the log names the two secrets, and the overdue alert fires.

**Voice notes** (row 2.70): `requestUpload` with `purpose: "message"` also admits audio (M4A / AAC /
MP3 / WebM / Ogg) up to 5 MB with a declared `durationSeconds` of 1 to 300 (`files.duration_seconds`);
any other purpose refuses audio, and a non-audio file refuses a duration. Same scan gate as every
upload. **Link preview images** (`link_preview`) are stored by messaging through `storeGenerated`
(JPEG / PNG / WebP), never uploaded by a client.

**Image variants** (`derive.ts`, row 2.64; message images and link preview images since 2.70): a
`clean` profile photo, academy logo, activity image, message image or link preview image
publishes the internal `file-derive` job; `files-derive` writes WebP copies bounded to 256 px and
1024 px (orientation applied, EXIF / GPS stripped, never enlarged) to `<objectKey>/v/<size>` and lists
them in `files.variants`. An attached logo's variants go to `brand-assets` with it. HEIC (an iPhone
photo) is decoded to raw pixels first (`heic-decode`, a libheif WASM) so Android / web get WebP and
no metadata can carry over; an image no decoder reads keeps serving its original. Clients ask for one
with `useFileDownloadUrl(fileId, "256")` (`@academorix/api/react`); avatars and `useLogoUrl` do.

Owner setup (buckets, GuardDuty, IAM user, secrets): `REMAINING-TASKS.md` 18.5. Check afterwards:
upload the EICAR test file in the console on staging → the row shows "Failed the virus scan" within two
minutes and an "An upload was blocked" notification arrives.

Tests: `files.test.ts`, `scan.test.ts` (every scan state), `derive.test.ts` (variants, EXIF / GPS stripped), `isolation.test.ts`, `migrations.test.ts`.
