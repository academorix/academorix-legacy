# files

Uploads / downloads for the care services through a **private Encore object-storage bucket**
(`care-files`, `public: false`, provisioned in the app's region). Nothing is ever public.

| Endpoint                                    | Method | Path                      | Notes                                                                                                         |
| ------------------------------------------- | ------ | ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `requestUpload`                             | POST   | `/files/uploads`          | type (PDF / JPEG / PNG / HEIC / WebP) + size (≤ 10 MB) checked first; returns a single-use upload URL on our API (15 min)       |
| `uploadContent`                             | PUT    | `/file-uploads?t=<token>` | **public by design**: the single-use token from `requestUpload` is the authorisation, in the query, never the path (ACA-2952 trace leak f2); bytes must match the declared type + size, and their magic bytes the declared type's family (`content-sniff.ts`, ACA-2218: PDF, picture, voice note; SVG goes through the sanitiser, video parts are not sniffed); writes to the bucket (the bucket has no browser CORS, so clients never PUT to it) |
| `completeUpload`                            | PUT    | `/files/:fileId/complete` | uploader only; the object must exist with the declared size; → `scanning` + `file-uploaded`                   |
| `downloadUrl`                               | GET    | `/files/:fileId/download` | clean files only; uploader, granted readers, or `documents.manage` for document files; signed GET URL (5 min; a message's voice note: its length + 60 s, at most 5 min, `voice-link.ts`); `?variant=256\|1024` signs a derived WebP when one exists |
| `attachFiles` / `grantReaders` / `fileInfo` | POST   | `/internal/files/*`       | owner services (messaging, documents)                                                                         |

**Virus scan** (`scan.ts`, ADR `apps/academorix/docs/src/internal/adr/0004-malware-scanning-guardduty.md`): a completed upload is
`scanning` and queued in `scan_queue`; it is not downloadable or attachable until a verdict.

- `local` provider (`encore run` / `encore test`): reads the object; the EICAR test string ⇒ `infected`, else `clean`.
- `guardduty` provider (staging / production): `care-files` is Encore-managed, so the object is copied
  (`s3.ts`, SigV4 over fetch, no SDK) to the scan-staging bucket GuardDuty Malware Protection for S3
  protects, chosen by the Encore environment NAME (`SCAN_BUCKET_BY_ENV_NAME` in `scan.ts`):
  `staging` → `academorix-scan-staging` and `prod` → `academorix-scan-prod` (eu-west-1);
  `staging-aws` → `academorix-scan-staging-aws` and `production-aws` → `academorix-scan-prod-aws` (me-central-1, the UAE, KS account 393764321955;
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
- No scanner configured for the environment (ACA-2192; `scanAvailable()`: no clamd URL on a GCP
  environment, or no scan-staging bucket and secrets elsewhere): `requestUpload` refuses before any row,
  link or object exists (`failed_precondition`, code `files_scanning_unavailable`), a link issued before
  stores nothing (`PUT` answers 503 with that code) and `completeUpload` removes the bytes and refuses.
  The apps show "Uploads aren't available yet. You can carry on without one." Nothing is marked clean.
- Generated files are behind the same gate (ACA-2223): `storeGenerated` (exports, link preview images,
  avatars, Studio props, brand logos, highlight and trial clips) refuses with `files_scanning_unavailable`
  before any object, row or export expiry exists, whatever its purpose. The owning service shows its own
  failure: an export job ends failed with "Exports aren't available yet: files can't be checked for
  viruses here, so none is made." (`storeExportFile`), a link preview keeps its text without the image,
  a brand import answers the coded refusal. Test: `generated-scanning-unavailable.test.ts`.
- Files stored before that refusal sit in `scanning` and are never served. `POST
  /internal/files/scan-refuse-stuck` lists them (`dryRun` defaults to true; `tenantId` narrows to one
  academy); with `dryRun: false` and no scanner configured it removes each object, marks the file
  `unscannable`, drops its queue row and audits `file.quarantined` (scanner `none`). Never clean. Call it
  again while `more` is true. The uploader and the academy's `audit.view` holders get one in-app notice
  per affected record (`file-quarantined` with `reason: "no_scanner"`, ACA-2222): "a file couldn't be
  checked and was removed", never a file or child name.
- `GET /internal/files/uploads-available` answers whether uploads are accepted here; the demo-world
  seed skips its file steps (logged count) when it answers false.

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

Owner setup: the scan-staging buckets `academorix-scan-staging-aws` / `academorix-scan-prod-aws`, GuardDuty
Malware Protection for S3 (tagging on) on them and on Encore's `care-files` bucket, threat alerts and the scan IAM
users are code now (`infra/platform`, stack `AcademorixUploadScan-<stage>`, ADR 0044), deployed by CI. The owner
only creates each scan user's access key and syncs `ScanAwsAccessKeyId` / `ScanAwsSecretAccessKey` from Infisical
to the environment itself (`--env staging-aws` / `--env production-aws`, never `--type production`):
`apps/academorix/docs/src/internal/runbooks/infra-platform.md` §7. The Ireland environments (`staging` / `prod`) keep the manual steps of
`cbc6fc6270:docs/history/REMAINING-TASKS.md` 18.5. Check afterwards:
upload the EICAR test file in the console on staging → the row shows "Failed the virus scan" within two
minutes and an "An upload was blocked" notification arrives.

Tests: `files.test.ts`, `scan.test.ts` (every scan state), `scan-region.test.ts` (bucket and region per environment, request host and signing region), `scanning-unavailable.test.ts` (refusal without a scanner, stuck-file cleanup), `derive.test.ts` (variants, EXIF / GPS stripped), `isolation.test.ts`, `migrations.test.ts`.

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
