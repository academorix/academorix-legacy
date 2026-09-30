# Implementation Plan

## Overview

This plan builds `@stackra/storage` — the Storage Port Type, drivers for S3, GCS, R2, Azure Blob Storage, the error taxonomy, the capability report, and conformance tests. The Storage Package gives a caller one way to store and retrieve objects under opaque keys, generate public URLs, and grant temporary access through signed URLs.

**The ordering follows the driver-based archetype from spec 014.** Errors and value types first, because every operation throws or returns one; then the Port Type and result types; then the Driver architecture; then the published surface and conformance tests.

**Four tasks are blocked on spec 013** (`defineKeyed`, `defineDriver`, `contributeKeys`). The blocked files are marked in tasks 10.1–10.5 and 11.1–11.5. The remainder of the spec reaches a passing build and test before hitting those blockers. requirements 1–8, 11, and 12 constain the Port Type and Drivers, which are buildable today.

**Counts.** 52 leaf tasks, of which 16 are optional. 3 checkpoints. 11 waves.

## Tasks

- [~] 1. Errors and value types
  - [x] 1.1 Write `src/errors/storage.error.ts` carrying `code` as an abstract readonly field. Write `src/errors/index.ts` as an explicit barrel naming each export. _Requirements: 3.10_
  - [x] 1.2 Write the seven failure identity errors: `src/errors/object-absent.error.ts` (code: `OBJECT_ABSENT`), `src/errors/access-denied.error.ts` (code: `ACCESS_DENIED`), `src/errors/unsupported-operation.error.ts` (code: `UNSUPPORTED_OPERATION`), `src/errors/invalid-key.error.ts` (code: `INVALID_KEY`), `src/errors/invalid-range.error.ts` (code: `INVALID_RANGE`), `src/errors/expiry-not-in-future.error.ts` (code: `EXPIRY_NOT_IN_FUTURE`), `src/errors/backend-failure.error.ts` (code: `BACKEND_FAILURE`, carrying cause). _Requirements: 3.1–3.6, 3.10_
  - [ ] 1.3* Write `src/errors/__tests__/storage-errors.test.ts`: each error carries its distinct `code`, exposes the offending key as a field, and builds a message naming both. The seven failure identities are pairwise distinct. _Requirements: 3.3, 3.10_

- [~] 2. Core types and the Port Type
  - [x] 2.1 Write `src/core/object-metadata.interface.ts` carrying key, size, content-type, etag, lastModified, versionId. _Requirements: 2.1, 2.2_
  - [x] 2.2 Write `src/core/get-result.type.ts` as `{ hit: true; body: Uint8Array; metadata: ObjectMetadata } | { hit: false; outcome: FailureOutcome }`. _Requirements: 1.1, 1.2, 1.3_
  - [x] 2.3 Write `src/core/put-options.interface.ts` (contentType, overwrite, ifMatch, ifNoneMatch) and `src/core/put-result.interface.ts` (etag, versionId). _Requirements: 4.1, 4.3_
  - [x] 2.4 Write `src/core/get-options.interface.ts` (versionId, range) and `src/core/delete-options.interface.ts` (versionId). _Requirements: 8.1–8.4_
  - [x] 2.5 Write `src/core/list-options.interface.ts` (prefix, pageSize, continuation, versions) and `src/core/listing-page.interface.ts` (objects, continuation). _Requirements: 7.1–7.8_
  - [x] 2.6 Write `src/core/copy-options.interface.ts` and `src/core/move-options.interface.ts` (overwrite, contentType). _Requirements: 4.1–4.6_
  - [x] 2.7 Write `src/core/signed-url-options.interface.ts` (expiresAt required, permission, contentType) and `src/core/signed-url-result.interface.ts` (url, expiresAt, permission). _Requirements: 6.1, 6.3, 6.4, 6.7_
  - [x] 2.8 Write `src/core/public-url-options.interface.ts` (versionId) and `src/core/public-url-result.interface.ts` (url). _Requirements: 5.1, 5.3_
  - [x] 2.9 Write `src/core/capability-report.interface.ts` (publicUrls, signedUrls, versioning, listing, rangeReads). _Requirements: 10.1–10.6_
  - [x] 2.10 Write `src/core/existence-result.type.ts` as `{ exists: true; metadata: ObjectMetadata } | { exists: false }`. _Requirements: 1.4_
  - [x] 2.11 Write `src/core/delete-result.interface.ts` (deleted: boolean). _Requirements: 1.5, 1.6_
  - [x] 2.12 Write `src/core/failure-outcome.interface.ts` with FailureIdentity type. _Requirements: 3.1–3.7_
  - [x] 2.13 Write `src/core/storage.interface.ts` declaring the Storage Port Type with eleven operations: put, get, delete, exists, list, copy, move, metadata, publicUrl, signedUrl, capabilities. Named `Storage` in this package. _Requirements: 1.1–1.8, 2.1–2.5, 3.1–3.10, 4.1–4.6, 5.1–5.5, 6.1–6.7, 7.1–7.8, 8.1–8.6, 9.1, 10.1_
  - [x] 2.14 Write `src/core/storage.token.ts` (STORAGE). _Requirements: 9.1_
  - [x] 2.15 Write `src/core/index.ts` as an explicit barrel exporting every core type. _Requirements: 12.7_
  - [ ] 2.16* Write `src/core/__tests__/storage-interface.test.ts`: Port Type name is `Storage`, every operation is async, Byte Payload is Uint8Array, every result union exists. _Requirements: 9.1, 9.2_
  - [ ] 2.17* Write `src/core/__tests__/signed-url-options.test-d.ts` in vitest typecheck mode: calling `signedUrl(key, {})` is a `@ts-expect-error` — expiresAt is required. _Requirements: 6.7_

- [ ] 3. Checkpoint: errors and core types typecheck and tests pass

- [ ] 4. S3 Driver
  - [ ] 4.1 Add `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` as catalog entries. _Requirements: 12.2_
  - [ ] 4.2 Write `src/drivers/s3/s3-storage-config.interface.ts`: bucket (required), region, endpoint, forcePathStyle, publicUrlBase. _Requirements: 9.6_
  - [ ] 4.3 Write `src/drivers/s3/s3-storage.ts` implementing Storage with AWS SDK S3Client. Implement put with PutObjectCommand, get with GetObjectCommand, delete with DeleteObjectCommand, exists with HeadObjectCommand, list with ListObjectsV2Command, copy with CopyObjectCommand. _Requirements: 1.1–1.8, 2.1–2.5, 4.1–4.6, 7.1–7.8_
  - [ ] 4.4 Write `src/drivers/s3/s3-Versioning.ts`: version-aware put returning versionId, get with versionId, delete with versionId, list with versions. _Requirements: 8.1–8.6_
  - [ ] 4.5 Write `src/drivers/s3/s3-PublicUrl.ts`: generate public URL from bucket, region, and key; use publicUrlBase if configured. Report `publicUrls: true` if bucket is public or publicUrlBase is set. _Requirements: 5.1–5.5, 10.2_
  - [ ] 4.6 Write `src/drivers/s3/s3-SignedUrl.ts`: use getSignedUrl from @aws-sdk/s3-request-presigner for read and write permissions. Report `signedUrls: true`. _Requirements: 6.1–6.7, 10.3_
  - [ ] 4.7 Write `src/drivers/s3/s3-capabilities.ts`: report publicUrls, signedUrls, versioning, listing, rangeReads all true for S3. _Requirements: 10.1–10.6_
  - [ ] 4.8 Write `src/drivers/s3/map-s3-error.ts` mapping NoSuchKey to OBJECT_ABSENT, AccessDenied to ACCESS_DENIED, InvalidRange to INVALID_RANGE, etc. _Requirements: 3.1–3.9_
  - [ ] 4.9 Write `src/drivers/s3/create-s3-storage.ts` validating config and constructing the Driver with an S3Client. The client receives credentials via injection. _Requirements: 9.7, 9.9, 12.8_
  - [ ] 4.10 Write `src/drivers/s3/define-s3-storage.ts` ← **BLOCKED on `defineDriver` (spec 013)**. _Requirements: 9.10_
  - [ ] 4.11 Write `src/drivers/s3/index.ts` as an explicit barrel. _Requirements: 9.3_
  - [ ] 4.12* Write `src/drivers/s3/__tests__/s3-storage.test.ts`: put, get, delete, list, copy, move against mocked S3 client. Verify ETag round-trip, versioning behavior. _Requirements: 1.1–1.8, 2.1–2.5, 4.1–4.6, 7.1–7.8, 8.1–8.6_
  - [ ] 4.13* Write `src/drivers/s3/__tests__/s3-capabilities.test.ts`: capability report matches actual backend behavior. _Requirements: 10.1–10.6_

- [ ] 5. GCS Driver
  - [ ] 5.1 Add `@google-cloud/storage` as a catalog entry. _Requirements: 12.2_
  - [ ] 5.2 Write `src/drivers/gcs/gcs-storage-config.interface.ts`: bucket (required), projectId, endpoint. _Requirements: 9.6_
  - [ ] 5.3 Write `src/drivers/gcs/gcs-storage.ts` implementing Storage with Google Cloud Storage client. _Requirements: 1.1–1.8, 2.1–2.5, 4.1–4.6, 7.1–7.8_
  - [ ] 5.4 Write `src/drivers/gcs/gcs-Versioning.ts` (GCS versioning support). _Requirements: 8.1–8.6_
  - [ ] 5.5 Write `src/drivers/gcs/gcs-PublicUrl.ts`. _Requirements: 5.1–5.5, 10.2_
  - [ ] 5.6 Write `src/drivers/gcs/gcs-SignedUrl.ts` using GCS signed URL generation. _Requirements: 6.1–6.7, 10.3_
  - [ ] 5.7 Write `src/drivers/gcs/gcs-capabilities.ts`. _Requirements: 10.1–10.6_
  - [ ] 5.8 Write `src/drivers/gcs/map-gcs-error.ts`. _Requirements: 3.1–3.9_
  - [ ] 5.9 Write `src/drivers/gcs/create-gcs-storage.ts` validating config. _Requirements: 9.7, 9.9, 12.8_
  - [ ] 5.10 Write `src/drivers/gcs/define-gcs-storage.ts` ← **BLOCKED on `defineDriver` (spec 013)**. _Requirements: 9.10_
  - [ ] 5.11 Write `src/drivers/gcs/index.ts`. _Requirements: 9.3_
  - [ ] 5.12* Write `src/drivers/gcs/__tests__/gcs-storage.test.ts`. _Requirements: 1.1–1.8, 2.1–2.5, 4.1–4.6_

- [ ] 6. R2 Driver
  - [ ] 6.1 Write `src/drivers/r2/r2-storage-config.interface.ts`: bucket (required), accountId, publicUrlBase (required for publicUrl). _Requirements: 9.6_
  - [ ] 6.2 Write `src/drivers/r2/r2-storage.ts` implementing Storage using S3-compatible API with R2 endpoint. Reuses S3 logic where possible. _Requirements: 1.1–1.8, 2.1–2.5, 4.1–4.6, 7.1–7.8_
  - [ ] 6.3 Write `src/drivers/r2/r2-PublicUrl.ts`: requires publicUrlBase in config; report `publicUrls: false` if not configured. _Requirements: 5.1–5.5, 10.2_
  - [ ] 6.4 Write `src/drivers/r2/r2-SignedUrl.ts`: use S3-compatible presigned URLs. _Requirements: 6.1–6.7, 10.3_
  - [ ] 6.5 Write `src/drivers/r2/r2-capabilities.ts`: report publicUrls (conditional), signedUrls: true, versioning: false (R2 has limited versioning), listing: true, rangeReads: true. _Requirements: 10.1–10.6_
  - [ ] 6.6 Write `src/drivers/r2/map-r2-error.ts`. _Requirements: 3.1–3.9_
  - [ ] 6.7 Write `src/drivers/r2/create-r2-storage.ts`. _Requirements: 9.7, 9.9, 12.8_
  - [ ] 6.8 Write `src/drivers/r2/define-r2-storage.ts` ← **BLOCKED on `defineDriver` (spec 013)**. _Requirements: 9.10_
  - [ ] 6.9 Write `src/drivers/r2/index.ts`. _Requirements: 9.3_
  - [ ] 6.10* Write `src/drivers/r2/__tests__/r2-storage.test.ts`. _Requirements: 1.1–1.8, 2.1–2.5_

- [ ] 7. Azure Blob Storage Driver
  - [ ] 7.1 Add `@azure/storage-blob` as a catalog entry. _Requirements: 12.2_
  - [ ] 7.2 Write `src/drivers/azure/azure-storage-config.interface.ts`: container (required), accountName, endpoint. _Requirements: 9.6_
  - [ ] 7.3 Write `src/drivers/azure/azure-storage.ts` implementing Storage with Azure BlobClient. _Requirements: 1.1–1.8, 2.1–2.5, 4.1–4.6, 7.1–7.8_
  - [ ] 7.4 Write `src/drivers/azure/azure-PublicUrl.ts`. _Requirements: 5.1–5.5, 10.2_
  - [ ] 7.5 Write `src/drivers/azure/azure-SignedUrl.ts` using Azure SAS tokens. _Requirements: 6.1–6.7, 10.3_
  - [ ] 7.6 Write `src/drivers/azure/azure-capabilities.ts`: report publicUrls, signedUrls, versioning all true. _Requirements: 10.1–10.6_
  - [ ] 7.7 Write `src/drivers/azure/map-azure-error.ts`. _Requirements: 3.1–3.9_
  - [ ] 7.8 Write `src/drivers/azure/create-azure-storage.ts`. _Requirements: 9.7, 9.9, 12.8_
  - [ ] 7.9 Write `src/drivers/azure/define-azure-storage.ts` ← **BLOCKED on `defineDriver` (spec 013)**. _Requirements: 9.10_
  - [ ] 7.10 Write `src/drivers/azure/index.ts`. _Requirements: 9.3_
  - [ ] 7.11* Write `src/drivers/azure/__tests__/azure-storage.test.ts`. _Requirements: 1.1–1.8, 2.1–2.5_

- [ ] 8. Memory Driver (optional, for testing)
  - [ ] 8.1 Write `src/drivers/memory/memory-storage-config.interface.ts`: no required config. _Requirements: 11.3_
  - [ ] 8.2 Write `src/drivers/memory/memory-storage.ts` implementing Storage with a `Map<string, { body: Uint8Array; metadata: ObjectMetadata }>`. _Requirements: 1.1–1.8, 2.1–2.5, 4.1–4.6_
  - [ ] 8.3 Write `src/drivers/memory/memory-capabilities.ts`: report publicUrls: false, signedUrls: false, versioning: false, listing: true, rangeReads: false. _Requirements: 10.1–10.6_
  - [ ] 8.4 Write `src/drivers/memory/create-memory-storage.ts`. _Requirements: 11.3_
  - [ ] 8.5 Write `src/drivers/memory/define-memory-storage.ts` ← **BLOCKED on `defineDriver` (spec 013)**. _Requirements: 11.3_
  - [ ] 8.6 Write `src/drivers/memory/index.ts`. _Requirements: 11.3_
  - [ ] 8.7* Write `src/drivers/memory/__tests__/memory-storage.test.ts`. _Requirements: 1.1–1.8, 2.1–2.5, 11.6_

- [ ] 9. Checkpoint: all Drivers build and pass their tests

- [ ] 10. Published surface, AGENTS.md and member conformance
  - [ ] 10.1 Write `src/index.ts` re-exporting a **subset** of `core` — the Port Type `Storage`, the token `STORAGE`, the result types, option types, metadata types, and every error class, but **not** `storageKeyed`. _Requirements: 12.7_
  - [ ] 10.2 Write `manifest.json` with `archetype: "platform"`, `package.json` with description (catalog dependencies only), `turbo.jsonc` with `tags: ["tier:lib"]`, `tsconfig.json` and `vitest.config.ts`. _Requirements: 12.1–12.5_
  - [ ] 10.3 Write `AGENTS.md` recording the `filesystem`/`storage` boundary, the word `drivers`, the Port Type name `Storage`, and the key-addressed/flat-namespace model. _Requirements: 12.6_
  - [ ] 10.4 Write `README.md` describing the capability and the boundary with filesystem. Write empty `CHANGELOG.md`. _Requirements: 11.2_
  - [ ] 10.5 Remove `packages/os/storage/config/storage.config.ts` and the `config/` directory. _Requirements: Discovery section_
  - [ ] 10.6* Write `src/__tests__/surface.test.ts`: the root export contains the Port Type, token, result types and every error class; contains no Provider Definition; no published class is a Driver base. _Requirements: 12.7_
  - [ ] 10.7* Write `src/__tests__/conformance.test.ts`: the seven task names are present, every dependency is a `catalog:` reference, the archetype and tier tag are declared, no module records a product or brand literal. Run the repository's verify command. _Requirements: 12.1–12.5_
  - [ ] 10.8* Write `src/__tests__/escaping-key-corpus.ts` holding the corpus for key edge cases: empty keys, whitespace keys, keys with `/` as prefix/middle/suffix, keys with special characters, keys at size boundaries. _Requirements: 1.7, 1.8, 11.5_

- [ ] 11. The Keyed Provider Definition and Driver Definitions
  - [ ] 11.1 Write `src/core/storage-core.module.ts` ← **BLOCKED on `defineKeyed`, `defineDriver`, `contributeKeys` (spec 013)**: declaring the Keyed Provider Definition with one Key Entry for S3 Driver with its config, one Key Entry for each additional Driver, Default Key. _Requirements: 9.4–9.10_
  - [ ] 11.2 Complete `src/drivers/s3/define-s3-storage.ts` using `defineDriver(S3_STORAGE, ...)`. _Requirements: 9.10_
  - [ ] 11.3 Complete `src/drivers/gcs/define-gcs-storage.ts`. _Requirements: 9.10_
  - [ ] 11.4 Complete `src/drivers/r2/define-r2-storage.ts`. _Requirements: 9.10_
  - [ ] 11.5 Complete `src/drivers/azure/define-azure-storage.ts`. _Requirements: 9.10_

- [ ] 12. Checkpoint: format:check, lint, typecheck, test and build all pass

- [ ] 13. Conformance tests (parameterized)
  - [ ] 13.1* Write `src/__tests__/conformance-parametrized.test.ts`: parameterize by Driver factory. All criteria of Requirements 1–8, 10–11 tested against each Driver. Exclude capabilities a Driver does not support. _Requirements: 11.1–11.6_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "2.1", "2.2", "2.3", "2.4", "2.5", "2.6", "2.7", "2.8", "2.9", "2.10", "2.11", "2.12"] },
    { "id": 1, "tasks": ["2.13", "2.14", "2.15"] },
    { "id": 2, "tasks": ["1.3", "2.16", "2.17", "4.1", "4.2"] },
    { "id": 3, "tasks": ["4.3", "4.4", "4.5", "4.6", "4.7", "4.8", "4.9", "4.11"] },
    { "id": 4, "tasks": ["5.1", "5.2", "5.3", "5.4", "5.5", "5.6", "5.7", "5.8", "5.9", "5.11"] },
    { "id": 5, "tasks": ["6.1", "6.2", "6.3", "6.4", "6.5", "6.6", "6.7", "6.9"] },
    { "id": 6, "tasks": ["7.1", "7.2", "7.3", "7.4", "7.5", "7.6", "7.7", "7.8", "7.10"] },
    { "id": 7, "tasks": ["8.1", "8.2", "8.3", "8.4", "8.6", "4.12", "4.13", "5.12", "6.10", "7.11", "8.7"] },
    { "id": 8, "tasks": ["10.1", "10.2", "10.3", "10.4", "10.5"] },
    { "id": 9, "tasks": ["10.6", "10.7", "10.8", "13.1"] },
    { "id": 10, "tasks": ["11.1", "11.2", "11.3", "11.4", "11.5"] }
  ]
}
```

## Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |
| 1.1 | 3.10 | Manual verification | — | Started 2026-09-25. |

## Notes

### Checkbox states

`[ ]` not started · `[~]` queued · `[-]` in progress · `[x]` complete. An execution agent flips these as it works; `tasks.md` is a live state store.

### Optional tasks

A `*` immediately after the closing bracket marks a task optional. Every test sub-task carries one.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, numeric references only. Parent and Checkpoint tasks carry no trailer.

### Blocked tasks

Tasks 11.1–11.5 are marked **← BLOCKED** and depend on spec 013's `defineKeyed`, `defineDriver`, `contributeKeys`. When spec 013 ships, these tasks move forward.

### Credential handling

Per `.agents/rules/secrets.md`, no credential value is written to any file. Drivers receive credentials through injection. The `create-*-storage.ts` functions take a client configured externally.

### Filesystem/Storage boundary

AGENTS.md must record the boundary explicitly:
- `filesystem`: Path-addressed, hierarchical, mutable, byte-range, append, Root Boundary containment
- `storage`: Key-addressed, flat namespace, whole-object, versioning, public URLs, signed URLs

This boundary was defined in spec 019 requirements.md lines 188–190.

---

**Implementation is a separate step — this skill plans only.**

**Document created**: 2026-09-25
**Status**: Ready for implementation
**Blocking issues**: Spec 013 (`defineKeyed`) for tasks 11.1–11.5