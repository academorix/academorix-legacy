# files

Uploads / downloads for the care services through a **private Encore object-storage bucket**
(`care-files`, `public: false`, provisioned in the app's region). Nothing is ever public.

| Endpoint                                    | Method | Path                      | Notes                                                                                                         |
| ------------------------------------------- | ------ | ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `requestUpload`                             | POST   | `/files/uploads`          | type (PDF / JPEG / PNG / HEIC / WebP) + size (≤ 10 MB) checked first; returns a signed PUT URL (15 min)       |
| `completeUpload`                            | PUT    | `/files/:fileId/complete` | uploader only; the object must exist with the declared size; → `scanning` + `file-uploaded`                   |
| `downloadUrl`                               | GET    | `/files/:fileId/download` | clean files only; uploader, granted readers, or `documents.manage` for document files; signed GET URL (5 min) |
| `attachFiles` / `grantReaders` / `fileInfo` | POST   | `/internal/files/*`       | owner services (messaging, documents)                                                                         |
| `scanResult`                                | POST   | `/files/scan-results`     | **public** (EventBridge API destination); `x-scan-webhook-secret` = `FilesScanWebhookSecret`; 503 until set  |

**Virus scan** (`scan.ts`, ADR `docs/adr/0002-malware-scanning-guardduty.md`): a completed upload is
`scanning` and queued in `scan_queue`; it is not downloadable or attachable until a verdict.

- `local` provider (`encore run` / `encore test`): reads the object; the EICAR test string ⇒ `infected`, else `clean`.
- `guardduty` provider (cloud envs): GuardDuty Malware Protection for S3 scans the object in place; its
  `Object Scan Result` event reaches `POST /files/scan-results`. `NO_THREATS_FOUND` ⇒ `clean`,
  `THREATS_FOUND` ⇒ `infected`, `UNSUPPORTED` ⇒ `unscannable`, `ACCESS_DENIED` / `FAILED` ⇒ stays `scanning`.
- `infected` / `unscannable` are quarantined: object removed, `file.quarantined` audited,
  `file-quarantined` v1 → notifications tells the uploader and the `audit.view` holders.
- `files-scan-sweep` (5 min) re-scans lost local messages and logs `virus-scan verdict overdue` (error,
  once per file) after 15 minutes.

**Enable GuardDuty (once per cloud environment, AWS console, the region of the `care-files` bucket):**

1. GuardDuty → Malware Protection for S3 → *Enable* → choose the Encore-provisioned `care-files` bucket,
   "All objects", tag scanned objects: on. Let it create the IAM role (or attach the documented policy).
2. Secrets: `encore secret set --type <env> FilesScanWebhookSecret` (a long random value).
3. EventBridge → API destinations → *Create connection*: auth type API key, header name
   `x-scan-webhook-secret`, value = the same secret. Destination: `https://<env api host>/files/scan-results`, POST.
4. EventBridge → Rules (default bus): pattern
   `{"source":["aws.guardduty"],"detail-type":["GuardDuty Malware Protection Object Scan Result"]}`,
   target = the API destination (retry 24 h, a DLQ queue recommended).
5. Check: upload the EICAR test file in the console → the row shows "Failed the virus scan" within a
   minute and an "An upload was blocked" notification arrives.

Tests: `files.test.ts`, `scan.test.ts` (every scan state), `isolation.test.ts`, `migrations.test.ts`.
