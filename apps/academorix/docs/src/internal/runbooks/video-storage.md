# Match video storage (the real bucket) — owner and operator runbook

Where a coach's recorded match is stored when it is uploaded from the browser (up to 8 GB; a 3 GB
match is 48 parts of 64 MiB; `files.size_bytes` is a 64-bit column since the files service's
migration 9). Code: `services/platform/files/src/modules/video/services/video-storage.service.ts`
(`S3MultipartVideoStorage`), `s3-multipart.ts`, `video-bucket.ts`. Design: ADR 0041; the GPU worker
reads the video through presigned links, never with credentials (ADR 0045).

**Nothing here is deployed or switched on by the build lane.** The code is built and tested with the
privacy switch off. Until every step below is done, in this order, the real bucket refuses every
call (`files_video_storage_not_configured`) and match video keeps using the local fake storage
(`video.storage.provider` = `fake` in every environment). **The last step, the privacy switch, is
yours only after you have signed the video privacy assessment** (`apps/academorix/docs/src/internal/policies/dpia-video-analysis.md`).

## The Doha bucket (GCS, ADR 0073): the path to use

Children's match video stays in **GCP me-central1 (Doha)** (ADR 0073, CTO ruling 27 Nov). The store
is `GcsResumableVideoStorage` (`services/platform/files/src/modules/files/functions/gcs-video.function.ts`), chosen by
`video.storage.provider` = `gcs`. The S3 bucket described further down (ADR 0045) is **superseded**:
it stays refused everywhere and is kept only in the deletion sweep until a later step removes it.
Do not create the AWS bucket or its IAM user.

**How it works.** One GCS resumable session per pending video, for exactly the object the server
named (`<academy uuid>/video/<file uuid>` or `.../skills/...`; never from the client). The declared
size and content type are pinned on the session and it can only create the object, never overwrite
one. The session URI is a bearer credential valid for up to a week: it goes back to the uploader in
the (sensitive) response only and is never logged, stored or cached; the app sends the bytes in
order, 32 MiB at a time, and asks again with the same idempotency key only when the session is
gone. The worker reads with one V4 signed GET URL (short-lived), signed by the service's own
runtime service account through IAM `signBlob`: **there is no key and no secret**. Deletion (purge,
removed file, academy erasure) needs only the bucket and the runtime identity.

**What stops it from running by accident** (all must hold; deletion needs only 2 and 3):

1. `video.privacy.assessmentSigned` is on (only after the owner signs the DPIA);
2. the environment has its bucket in `VIDEO_GCS_BUCKET_BY_ENV_NAME` (`video-bucket.ts`, empty today).
   The map is validated when the files service starts: a location other than exactly
   `me-central1` throws, so the service does not start with video pointed elsewhere;
3. the service runs on GCP (the metadata server gives its identity); anywhere else it refuses;
4. GCS itself reports the bucket as the **region** `ME-CENTRAL1` (asked before the first use; a
   multi-region, dual-region or any other region refuses);
5. `video.storage.provider` is `gcs`.

**Infrastructure (a later, owner-approved step; nothing here is applied by agents):**

- a private bucket per environment in **me-central1** (single region): uniform bucket-level access,
  public access prevention enforced, object versioning off, a lifecycle rule deleting raw video
  under `*/video/` and `*/skills/` after 30 days (this also removes an object a session created
  after an academy's erasure: GCS cannot list or cancel sessions by object name), CMEK in
  me-central1 if the DPIA asks for it;
- CORS for the app's own origins only: methods `PUT`, `OPTIONS`; request headers `Content-Range`,
  `Content-Type`; response headers `Range` (the app reads how much a session holds from it);
- IAM: the Encore service's runtime service account gets object create / get / delete / list on
  this bucket only (for example `roles/storage.objectAdmin` on the bucket) and Service Account
  Token Creator **on itself** (for `signBlob`); nothing at project level;
- then fill `VIDEO_GCS_BUCKET_BY_ENV_NAME` with `{ bucket, location: "me-central1" }` (a code
  change), choose `gcs` per environment, and only after the owner signs, the privacy switch.

Staging uses synthetic or licensed adult footage only; never children's footage.

## The superseded S3 bucket (ADR 0045, refused everywhere)

The sections below describe the earlier AWS path. They are kept for the record and for the deletion
sweep; do not follow them.

**Who does what.** The owner does the AWS, Infisical and signing steps; an operator flips the flags.
Agents never see or set a value: they only use names. No `encore secret set` by hand and no `.env`
file: values live in Infisical and are synced (as in `apps/academorix/docs/src/internal/runbooks/video-worker.md` step 7).

## What stops it from running by accident

The real storage answers a request only when ALL of these hold; otherwise it refuses and never falls
back to the fake. (Deletion, `remove` and academy erasure, needs only conditions 2 and 3: closing the
switch must never leave video that cannot be purged.)

1. the platform flag `video.privacy.assessmentSigned` is on (off in development, staging and
   production; nobody can override it per academy or per member);
2. the environment has its bucket in `VIDEO_BUCKET_BY_ENV_NAME` (`video-bucket.ts`, empty today);
3. both secrets `VideoBucketAwsAccessKeyId` and `VideoBucketAwsSecretAccessKey` have a value;
4. the flag `video.storage.provider` is `s3` (otherwise the fake is used and the bucket is not asked).

The S3 region is fixed in code to **me-central-1**. History: this plan kept children's video in the UAE;
ADR 0073 superseded it, and children's video is stored in Qatar (Doha) in the GCS store above.

## 1. Create the private bucket (once per environment)

Names are global in AWS; use for example `academorix-video-staging` and `academorix-video-prod`
(whatever you choose goes into step 4). Use the AWS account of the Encore environment (`staging-aws`,
`production-aws`).

1. AWS console → region **Middle East (UAE) me-central-1** → **S3** → **Create bucket**.
2. **Bucket name**: your name. **Object Ownership**: ACLs disabled. **Block Public Access**: leave
   **Block all public access** ticked (all four boxes).
3. **Bucket Versioning**: **Disable** (a deleted video must be gone, and versions would keep it).
4. **Default encryption**: **SSE-S3** (Amazon S3 managed keys). Bucket Key on.
5. **Create bucket**. Then open the bucket.
6. **Permissions** → **Bucket policy** → **Edit** → paste a policy that denies plain HTTP:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "TlsOnly",
         "Effect": "Deny",
         "Principal": "*",
         "Action": "s3:*",
         "Resource": ["arn:aws:s3:::BUCKET", "arn:aws:s3:::BUCKET/*"],
         "Condition": { "Bool": { "aws:SecureTransport": "false" } }
       }
     ]
   }
   ```

   Replace both `BUCKET` with the bucket name. **Save changes**.

7. **Management** → **Create lifecycle rule**:
   - Rule 1 "expire raw video": name `expire-after-35-days`, scope **Apply to all objects**, action
     **Expire current versions of objects** after **35** days. (The product deletes a video after
     30 days itself; this is the safety net.)
   - Rule 2 "abort unfinished uploads": name `abort-incomplete-uploads`, scope all objects, action
     **Delete expired object delete markers or incomplete multipart uploads** → **Delete incomplete
     multipart uploads** after **7** days.
8. **Permissions** → **Cross-origin resource sharing (CORS)** → **Edit** and paste (replace the
   origins with the console's exact origins for this environment; no wildcard):

   ```json
   [
     {
       "AllowedOrigins": ["https://console.academorix.com"],
       "AllowedMethods": ["PUT"],
       "AllowedHeaders": ["*"],
       "MaxAgeSeconds": 3000
     }
   ]
   ```

   No `ExposeHeaders` is needed: the server completes the upload with the part ETags it reads
   itself, so the browser never reads an ETag. Staging uses the staging console origin
   (`https://staging.console.academorix.com` and, for the UAE staging, the `.online` host the
   console runs on); production only the production console origin.

9. **Do not** add a bucket logging or replication rule to another region. The worker's input links are
   presigned GETs of this bucket and need nothing else.

## 2. Make the IAM user (once per environment)

1. AWS console → **IAM** → **Users** → **Create user** → name `academorix-video-bucket-staging`
   (or `-prod`) → **no** console access → **Next** → **Attach policies directly** → **Create
   policy** → **JSON** and paste (replace `BUCKET`):

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "Objects",
         "Effect": "Allow",
         "Action": [
           "s3:PutObject",
           "s3:GetObject",
           "s3:DeleteObject",
           "s3:AbortMultipartUpload",
           "s3:ListMultipartUploadParts"
         ],
         "Resource": "arn:aws:s3:::BUCKET/*"
       },
       {
         "Sid": "Listing",
         "Effect": "Allow",
         "Action": ["s3:ListBucket", "s3:ListBucketMultipartUploads"],
         "Resource": "arn:aws:s3:::BUCKET"
       }
     ]
   }
   ```

   Name the policy `academorix-video-bucket-staging` (or `-prod`), then attach it to the user.

2. The user → **Security credentials** → **Create access key** → use case **Application running
   outside AWS** → create. Do not download a file and do not paste the values anywhere but step 3.

## 3. Put the keys in Infisical and sync them to Encore

1. Infisical → project **academorix-legacy** → **Secrets** → environment **Staging** → folder
   **/services/backend** → **Add secret**: name `VideoBucketAwsAccessKeyId`, value = the access key
   id; again for `VideoBucketAwsSecretAccessKey` = the secret access key. Repeat in **Production**
   with the production user's keys. In **Development** add both with an empty value (the secrets are
   declared everywhere, and Encore will not provision an environment with an undefined one). Put
   the values in Infisical **first**; an empty value is fine for now.
2. Then ONE full sync per environment, **with no secret names on the command line**, from a
   checkout of the launch base that already holds the video lane (the one that declares both
   `secret("VideoBucketAwsAccessKeyId")` and `secret("VideoBucketAwsSecretAccessKey")`). Names on
   the command line only filter the `secret("…")` declarations of the checkout the script runs in,
   so from an old checkout they match nothing and the sync does nothing without saying so; and a
   sync skips empty values on purpose. Run from the repo root:

   ```bash
   pnpm academorix secrets sync-to-encore dev local,dev,pr
   pnpm academorix secrets sync-to-encore staging env=staging
   pnpm academorix secrets sync-to-encore staging env=staging-aws
   pnpm academorix secrets sync-to-encore prod prod
   pnpm academorix secrets sync-to-encore prod env=production-aws
   ```

   The bucket map in step 4 and the AWS accounts in step 1 are keyed by the name the backend runs
   as (`staging-aws`, `production-aws`), so the `-aws` lines must run too once an environment runs under
   that name (as `apps/academorix/docs/src/internal/runbooks/video-worker.md` step 7 does for its own secret): a mapped bucket
   whose keys are missing makes every video deletion fail and retry. Confirm the environment names
   in the Encore dashboard before step 4. Before the move to `-aws`, skip the `-aws` lines.

3. Prove it in BOTH places. `check-secrets.sh` reads Infisical only (no value is printed; each name
   shows OK, EMPTY, WRONG or MISSING), so it cannot show that the sync reached Encore:

   ```bash
   pnpm academorix secrets check-secrets staging
   pnpm academorix secrets check-secrets prod
   encore secret list VideoBucketAwsAccessKeyId VideoBucketAwsSecretAccessKey
   ```

   `encore secret list` shows, per secret, the environments that have a value. Both names must
   list every environment you synced (an empty cell means that environment has none: sync again).

   Do all of this **before** the backend change that declares the two secrets is deployed to an
   environment.

## 4. Fill `VIDEO_BUCKET_BY_ENV_NAME` (a code change, by infrastructure)

In `services/platform/files/src/modules/video/services/video-bucket.service.ts` add one line per environment, keyed by the Encore
environment **name** exactly as `SCAN_BUCKET_BY_ENV_NAME` is in `scan.ts`:

```ts
export const VIDEO_BUCKET_BY_ENV_NAME = {
  "staging-aws": "academorix-video-staging",
  "production-aws": "academorix-video-prod",
};
```

(Names only; the region is fixed to me-central-1 in the same file.) Merge and deploy through the
normal pipeline. With the map filled and the privacy switch still off, the storage still refuses.

## 5. Choose the provider (operator, per environment)

Operator console → **Flags** → `video.storage.provider` → global override **`s3`** → reason
"real video bucket ready". Match video still refuses: the privacy switch is off. To go back at any
time set it to `fake` (a video already stored in the bucket is then not readable by the app until
you set it to `s3` again, so do this only before real uploads).

## 6. The privacy switch (only after the owner signs)

Do **not** do this step until the owner has signed the video privacy assessment
(`apps/academorix/docs/src/internal/policies/dpia-video-analysis.md`, including the storage and GPU sections) and the signature
is recorded in that file. Then the operator: Operator console → **Flags** →
`video.privacy.assessmentSigned` → global override **on** → read the statement shown, tick "I have
read this statement and confirm it is true" → reason "video privacy assessment signed on DATE".
This is an attestation (ACA-2587): config records the operator, the time and the statement version
confirmed. When the statement's version changes in code (`ATTESTATIONS` in
`packages/academorix/api/src/core/platform/attestations.ts`), the switch reads off and the Flags page asks for it
to be confirmed again. It is global: it cannot be set for one academy or one member. Switching it off again
closes the bucket to new video at once (creating, completing and reading refuse). Deleting still
works with the switch off, as long as the bucket and the two secrets exist: the purge and the
erasure of an academy never depend on the switch.

Note: this flag opens the storage only. Analysis itself stays behind `video.analysis` and the
runner flag `video.analysis.runner` (`apps/academorix/docs/src/internal/runbooks/video-worker.md`).

## 7. Check it (staging first)

1. As a coach on a test academy with `video.analysis` on, upload a short clip from the browser.
   It should upload in one part (a file under 64 MiB is one part). Then a file over 64 MiB: two
   parts. Stop the upload half way (close the tab), reopen the match and press upload again with the
   same file: only the missing parts are sent.
2. AWS console → **S3** → the bucket → the object `<academy uuid>/video/<file uuid>` exists after
   the upload finishes, with **Server-side encryption: SSE-S3**. No incomplete upload is left:
   **Management** → **Multipart uploads** is empty (the lifecycle rule also clears strays after 7
   days).
3. Delete the match in the console: the object is gone within a minute. Close the academy (tenant
   erasure): everything under `<academy uuid>/video/` and `<academy uuid>/skills/` goes, including
   unfinished uploads.
4. If the upload answers "Match video storage is not configured until the video DPIA is signed":
   one of the four conditions at the top is not met. Check them in that order: the privacy flag,
   the bucket in the map, the two secrets, the provider flag.
5. If S3 answers `AccessDenied` in the logs (the log line carries the S3 code only): the IAM policy
   in step 2 does not match the bucket name. If the browser's PUT fails with a CORS error: step 1.8
   (the origin is not exactly the console's).

## Cost and limits

- Part size is `max(64 MiB, size / 9000)` rounded up to a whole MiB: at most 9000 parts (S3 allows
  10 000), each between 5 MiB (except the last) and 5 GiB. A part link works for 60 minutes; the
  app asks for fresh links for the missing parts when an upload is resumed.
- Resume survives a page reload: the console keeps the upload's idempotency key in the browser per
  match and file (size and date, never the name); choosing the same file again continues with the missing parts.
  Another browser or a cleared one starts the upload again (the old pending upload is replaced).
- A part link is signed with its exact `Content-Length`, so S3 refuses a body of another size.
- Deleting always reaches both storages, whichever the provider flag picks: with a real bucket
  configured and the provider on `fake`, it also sweeps the real bucket; with the provider on `s3`, it
  also removes any parts the fake left in the private bucket. So replacing a pending upload, a purge
  and a removal depend on S3 being reachable (fail closed on purpose). A mapped bucket whose keys
  cannot be read makes a purge fail and retry; it never reads as "nothing to delete".
- The saved resume key (browser `localStorage`) is per match, size and date of the file, never its name; it is
  forgotten after success, a refusal, or a server answer that resuming cannot fix.
- The storage's calls (S3 round trips) run after the pending row is committed, never inside the
  database transaction; if they fail, the pending row is removed again. A closed storage refuses
  before any row changes.
- Storage: US$ per GB-month for S3 Standard in me-central-1 (read the price in the AWS console or
  with the CLI, never from memory); videos are kept 30 days.
