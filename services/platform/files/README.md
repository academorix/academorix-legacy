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
  protects, chosen by the Encore environment NAME (`SCAN_BUCKET_BY_ENV_NAME` in `scan.ts`):
  `staging` → `academorix-scan-staging` and `prod` → `academorix-scan-prod` (eu-west-1);
  `staging-aws` → `academorix-scan-staging-aws` and `prod-aws` → `academorix-scan-prod-aws` (me-central-1, the UAE, KS account 393764321955;
  regional endpoint `<bucket>.s3.me-central-1.amazonaws.com`, SigV4 signed for the same region). Any other
  name (previews, local, test, a misspelt name) is not configured: files stay `scanning`, never another region. The sweeper reads the copy's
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

Owner setup (buckets, GuardDuty, IAM user, secrets): `REMAINING-TASKS.md` 18.5. For each of
`academorix-scan-staging-aws` and `academorix-scan-prod-aws`, in the KS AWS account (393764321955), region me-central-1
(me-central-1 is an opt-in region: enable it first):
1. S3 → create the bucket with Block all public access on and a lifecycle rule that expires objects after 1 day.
2. GuardDuty → Malware Protection for S3 → protect that bucket, with "Tag objects" on.
3. IAM → one user per environment with a policy allowing `s3:ListBucket` on the bucket and `s3:PutObject`,
   `s3:GetObjectTagging`, `s3:DeleteObject` on `bucket/*`; create an access key.
4. Set `ScanAwsAccessKeyId` / `ScanAwsSecretAccessKey` on the environment itself, `--env staging-aws` / `--env prod-aws` (never `--type production`, which would also hit other
   environments of that type); a human sets the values, never in a file. Check afterwards:
upload the EICAR test file in the console on staging → the row shows "Failed the virus scan" within two
minutes and an "An upload was blocked" notification arrives.

Tests: `files.test.ts`, `scan.test.ts` (every scan state), `scan-region.test.ts` (bucket and region per environment, request host and signing region), `derive.test.ts` (variants, EXIF / GPS stripped), `isolation.test.ts`, `migrations.test.ts`.

## SVG logos (backlog V10)

Status: built, **off**. The capability flag `branding.svgLogo` is off in every environment,
development included. It must stay off until an independent security review of
`svg-sanitize.ts`, `svg-raster.ts` and the three call sites below is signed off. With the flag off
an SVG is refused exactly as before.

What happens to an SVG, flag on, purpose `brand_logo` only:

1. `requestUpload` checks the flag for the caller's academy and the size (512 KB).
2. The upload PUT (`upload.ts`) runs `sanitizeSvg` on the body. It parses with a strict XML parser
   (`saxes`) and rebuilds the file from an allow-list of drawing elements and attributes, written
   by our own serialiser. Scripts, event handlers, `foreignObject`, `image`, animation, links,
   every address that is not a same-document `#id`, style sheets with an at-rule or a URL, and
   everything outside the SVG namespace are dropped. A file with entity definitions, one that is
   not well-formed, not UTF-8, compressed, without a size, too complex, or with nothing left to
   draw is refused with a plain message and nothing is stored. It must also draw (`svgRenders`).
3. `completeUpload` downloads the stored object and requires `isSanitizedSvg` (sanitising it again
   changes nothing). Otherwise the object is removed and the request refused.
4. After a `clean` virus verdict, `deriveFile` checks `isSanitizedSvg` once more and writes the
   WebP sizes (`256`, `1024`) and the PNG set: `favicon-16` / `-32` / `-48`, `apple-180`,
   `maskable-192` / `-512`, `email`. Renders are bounded in pixels and time.
5. Only the raster copies go to the public `brand-assets` bucket. The clean SVG stays in the
   private bucket (signed URL, storage origin). The logo's public address is the `email` PNG.

For the reviewer: the tests with hostile files are `svg-sanitize.test.ts` (pure),
`svg-raster.test.ts` (pure) and `svg-upload.test.ts` (Encore runtime). Things worth a second
pair of eyes: the element and attribute allow-lists, the CSS rule (`inertStyleSheet` drops a sheet
rather than cleaning it), parser choice and version, librsvg limits inside the pinned `sharp`, and
whether keeping `<style>` and `<filter>` at all is worth the surface.

Not built: the suggested dark-background variant, and using the favicon / app-icon copies for the
browser tab and the installable app (they are stored and addressable, nothing reads them yet).
