# files

Uploads / downloads for the care services through a **private Encore object-storage bucket**
(`care-files`, `public: false`, provisioned in the app's region). Nothing is ever public.

| Endpoint                                    | Method | Path                      | Notes                                                                                                         |
| ------------------------------------------- | ------ | ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `requestUpload`                             | POST   | `/files/uploads`          | type (PDF / JPEG / PNG / HEIC / WebP) + size (≤ 10 MB) checked first; returns a signed PUT URL (15 min)       |
| `completeUpload`                            | PUT    | `/files/:fileId/complete` | uploader only; the object must exist with the declared size; → `scanning` + `file-uploaded`                   |
| `downloadUrl`                               | GET    | `/files/:fileId/download` | clean files only; uploader, granted readers, or `documents.manage` for document files; signed GET URL (5 min) |
| `attachFiles` / `grantReaders` / `fileInfo` | POST   | `/internal/files/*`       | owner services (messaging, documents)                                                                         |

**Virus-scan hook (placeholder):** the `files-virus-scan` subscription to `file-uploaded` calls
`scan()`, which currently marks every file clean — and logs `files: VIRUS SCAN NOT CONFIGURED`
(warn, file id + purpose only) for each one, so the gap is visible in every environment until
the owner picks a provider. Swap in a provider there; infected files are
removed from the bucket and never downloadable.

Tests: `files.test.ts` (4, incl. isolation), `migrations.test.ts` (2).
