# C-12: swallowed bucket deletion failures in `files` (2026-11-17)

Status: finding and proposed fix, plan only. Nothing here is implemented; no code was changed.
Source: ISSUE-REGISTER C-12, "services/platform/files/api.ts:697-703, derive.ts:171-176: the cleanup
helper swallows bucket deletion failures before deleting file rows: retention promises elsewhere may
be affected."

**The fix proposed below is HIGH RISK (retention, data deletion). It needs the owner's yes, a
reviewer who reads the diff line by line, and a staged rollout (section 7).**

Line numbers are from branch `claude/platform-foundations-c7c5a4` at commit `493976890`. The two
lines the register names have moved: the strict helper is now `removeObjectStrict` at
`services/platform/files/api.ts:699-706`, and the non-strict path it sits beside is
`removeOwnedFiles` at `api.ts:806-851`. `removeVariants` is `derive.ts:171-176`, unchanged.

## 1. What the register line really points at

There is no single "cleanup helper". The same pattern, "try to remove the object, log or ignore a
failure, then delete the row anyway", is repeated in seven places. Once the row is gone, nothing in
the system knows the object's key any more, so nothing ever retries it. One purpose
(`staff_official_photo`) was already made strict after the 2026-11-14 review (H4); every other
purpose, and every other path, still swallows.

## 2. What happens today, step by step

### 2.1 `removeOwnedFiles` (the helper every owner service calls), `api.ts:806-851`

1. Owner service calls `files.removeOwnedFiles({ ownerId, purpose, fileIds? })` (callers in section 3).
2. Inside `withTenant`, `api.ts:822-826` loads the matching `FileRow`s.
3. For each row:
   - `api.ts:830-832`: a `match_video` or `skill_clip` file goes through `videoStorage().remove(...)`,
     which deletes each part with `.catch(warn)` (`video-storage.ts:114-119`). It never throws.
   - `api.ts:833-840`, only for `STRICT_REMOVAL_PURPOSES` (`staff_official_photo`, `api.ts:696`):
     `removeObjectStrict` (`api.ts:698-706`) throws on any error except `ObjectNotFound`. The throw
     rolls the transaction back, so every row stays and the owner retries.
   - `api.ts:841-844`, every other purpose: `careFiles.remove(f.objectKey).catch(warn)` then
     `removeVariants(...)`. `removeVariants` (`derive.ts:171-176`) is also `.catch(warn)`.
   - `api.ts:846`: `dequeueScan(objectKey)` removes the scan-queue entry.
4. `api.ts:848`: `em.nativeDelete(FileRow, ...)` deletes all the rows, whatever happened to the
   objects. It returns `{ removed: rows.length }`, so the caller is told the removal worked.

Result for a swallowed failure: the row is gone, the object (and any variants or video parts) stay
in `care-files`, the only record of the key (`files.object_key`) is deleted, the caller got a success
answer, and the only trace is one `warn` log line (`files: remove failed` or `files: variant remove
failed`).

### 2.2 Tenant erasure, `erasure.ts:27-54`, then `services/lib/tenant-erasure.ts`

1. `tenancy` publishes `due`; `onTenantErasure` (`erasure.ts:50-62`) calls `removeObjects` first.
2. `erasure.ts:30-36` reads every `files` row's `object_key`, `purpose`, `size_bytes` (the academy's
   own keys, the only source of keys).
3. For each row `erasure.ts:38-48`: match-video and skill-clip parts (`.catch(() => undefined)`,
   line 42), the original in `care-files` (line 43), each variant (line 44), the same key in the
   public `brand-assets` bucket (line 46) and its variants (line 47). All six-plus calls are
   `.catch(() => undefined)`: no log, no count, no distinction between "already gone" and "S3 said
   500".
4. `erasure.ts:50`: `removePrefix(videoJobsPrefix(tenantId))` (`video-job-files.ts:43-50`) lists the
   `<tenant uuid>/video-jobs/` prefix and removes each entry with `.catch(() => undefined)` (line 47),
   and still counts it as removed.
5. `erasure.ts:60-62`: `handleTenantErasure(...)` hard-deletes every tenant-owned row and the
   `scan_queue` rows (`DELETE ... WHERE tenant_id = ?`, `lib/tenant-erasure.ts:166`), then the
   `tenancy.tenant-erasure-handled` receipt is published. When every service has reported, the
   academy flips `erasing` to `erased`.

Result for a swallowed failure: the object stays in `care-files` for ever, the keys are deleted
with the rows, the receipt says "files: done", and the academy shows `erased`. Redelivery cannot
help: the handler did not throw, and a second run finds no rows and so no keys.

### 2.3 Export purge, `exports.ts:52-93` (hourly `files-export-purge`)

1. Select due rows from `export_expiry` (`exports.ts:53-59`).
2. `exports.ts:69-75`: `careFiles.remove(...)` with a `.catch` that only warns. The comment on line 68
   says "if that fails the row stays and the next sweep tries again". The code does not do that: the
   catch swallows, so execution continues.
3. `exports.ts:77-78`: variants removed (swallowed again), `FileRow` deleted.
4. `exports.ts:81-85`: `dequeueScan` and `DELETE FROM export_expiry`.

Result: the comment and the code disagree. A failed delete leaves the export object, which can be a
pay run's bank file with full IBANs (`AGENTS.md` PII table), with no row and no `export_expiry`
entry. The "one day" promise is broken silently and for good.

### 2.4 Direct video purges, `video-upload.ts:63-78, 276-310` and `skill-clip.ts:170-190`

`removePending`, `purgeMatchVideo` and `purgeSkillClip` call `videoStorage().remove(...)` (which
swallows per part, `video-storage.ts:114-119`), then `nativeDelete` the rows. These are the
30-day raw match video purge, the abandoned-upload purge and the skill-clip purge (consent
withdrawal, retention). `videoStorage()` always returns `LocalFakeVideoStorage`
(`video-storage.ts:152`), whose parts live in `care-files`; the S3 implementation refuses until the
video DPIA is signed. So this is latent in production today but live in staging and local.

### 2.5 Quarantine, `scan.ts:251-255`

After an `infected` or `unscannable` verdict the object removal is `.catch(warn)`; the row stays
(status `infected`), but `settle` then goes on to the audit entry and `dequeueScan`, so the queue
entry that would have prompted a replay is gone. The row is never downloadable (needs `clean`), but
the unsafe object stays in the private bucket.

### 2.6 Smaller "object with no row" leaks, same cause

- `api.ts:496, 505` (`completeUpload` refusing a mismatched or unsafe upload): `.catch(() => undefined)`;
  the row stays pending, so these are cleaned by the pending-upload sweep only where one exists.
- `api.ts:1027` (`storeGenerated` rolled back): object removal swallowed; the row never committed, so
  nothing at all records the key.
- `derive.ts:160-163`: variants rendered for a file deleted meanwhile are removed with the same
  swallowing helper.
- Demo and review purges (`demo-purge.ts` through `lib/seed/purge-all.ts`, `purgeSample`): delete
  rows only, never objects. `purgeReviewTenant` is allowed in production (the App Store review
  academy). By design in non-production; in production it orphans the reviewer's uploads on each
  refresh. Same end state, different cause; listed so the fix does not miss it.

## 3. Callers and what they assume

`removeOwnedFiles` callers (grep across `services/`, excluding tests):

| Caller | Purpose | What it does with the answer |
| --- | --- | --- |
| `care/safety/member-erasure.ts:67` | `pickup_photo` (account erasure) | trusts it; then nulls `photo_ref` and audits "pickupRowsCleared". A guardian's face photo. |
| `coaching/development/api-avatars.ts:63` | avatar slots | consent withdrawal; says "safe to repeat" but a repeat finds no rows |
| `coaching/video-analysis/highlights.ts:140` | `highlight_clip`, `highlight_reel` | rejection, consent withdrawal, season end (blurred children) |
| `coaching/video-analysis/trial-day.ts:849, 934` | `trial_clip` | trial retention date, withdrawal; line 849 also `.catch(() => undefined)` |
| `comms/community/lifecycle.ts:65` | `community_media` | post removal, photo-consent withdrawal |
| `platform/activity/comments.ts:584` | `activity_attachment` | after the comment is deleted |
| `platform/tenancy/account.ts:123` | `entity_document` | `.catch(warn)` on top (swallows a second time) |
| `platform/tenancy/staff-photos.ts:301, 1332` | `staff_official_photo` | the only strict one; retries from its own sweep |
| `comms/messaging/api.ts:2248` | `link_preview` | message retention; `.catch(warn)` on top |
| `comms/messaging/unfurl.ts:264` | `link_preview` | `.catch` on top |
| `coaching/studio/props.ts:203` | `studio_prop_model` | rollback cleanup, `.catch(() => undefined)` |
| `money/finance/api.ts:1680` | `export` | rollback cleanup (bank details), `.catch(() => undefined)` |
| `video-analysis` retention crons | `purgeMatchVideo`, `purgeSkillClip` (section 2.4) | 30-day raw video purge |

Other deleters: erasure (2.2), export purge (2.3), demo and review purges (2.6).

## 4. Which promises are at risk

| Promise | Where it is written | Path that can break it |
| --- | --- | --- |
| Tenant erasure hard-deletes files, then reports `erased` | `docs/policies/tenant-erasure.md` lifecycle table, "Operational and personal data (… files …): Hard-delete" | 2.2: receipt sent and rows gone with objects left; the one case with no way back |
| Export files removed after one day | `exports.ts:19-23`, `AGENTS.md` PII table | 2.3 |
| Raw match video purged after 30 days; skill clips within retention, on withdrawal | `docs/policies/ai-retention.md:48`, `AGENTS.md` PII table | 2.1 and 2.4 |
| Highlight clips, trial clips, avatars, community photos deleted on consent withdrawal | `AGENTS.md` PII table, `dpia-video-analysis.md` and the avatar and community DPIAs | 2.1 |
| Pickup guardian photo erased with the account | `care/safety/member-erasure.ts` | 2.1 |
| Quarantined file's object removed | `scan.ts:40` comment | 2.5 |
| Staff official photo deleted on rejection, replacement, 30 days after leaving, erasure | `AGENTS.md` PII table | already strict for rejection, replacement and leaving; the erasure path (2.2) is not |

A row gone while its object stays means: the object is orphaned, the key is lost, and no sweep,
cron or redelivery will ever delete it.

### Who could still read an orphaned object

- **Through the product: nobody new.** Every download starts at a `files` row (`downloadUrl`,
  `ownedFileUrl`, `fileContent`); with the row gone each answers `not_found`. A signed URL minted
  just before the deletion stays valid for its TTL, `DOWNLOAD_TTL_S` = 5 minutes (`api.ts:165`).
- **The bucket is private** (`bucket.ts`: `public: false`, never made public). Anyone holding bucket
  credentials can read orphans: the app's own IAM role, anyone with AWS console access to the
  account, and anything that lists the bucket (for example the scan staging copy process, which only
  sees keys it is told about). This is a data-at-rest exposure, not an open door.
- **Public copies.** Only `brand_logo` goes to the public `brand-assets` bucket
  (`brand-assets.ts`). Erasure tries to remove those (`erasure.ts:46-47`, also swallowed), so an
  erased academy's logo and its variants can stay world-readable at a guessable
  `<tenant uuid>/<file uuid>` URL. `removeOwnedFiles` never touches `brand-assets` at all; no caller
  lists `brand_logo` today, but a future one would leave the public copy.
- **Backups and versions.** `care-files` is `versioned: false`, so a successful delete is a real
  delete; an orphan is a live object. I did not verify the deployed bucket lifecycle rules
  (`infra/platform` says buckets are versioned with lifecycle; the Encore-provisioned `care-files`
  may differ). Check this before sizing the exposure window.

## 5. How often can it happen

I cannot measure this from the repo: no metric counts bucket deletion failures, erasure logs
nothing at all, and the other paths log a single `warn` that no alert is built on. Reasoning only:

- **Triggers.** S3 5xx or `SlowDown` throttling, a network timeout, an IAM or KMS misconfiguration
  (a role missing `s3:DeleteObject` or `kms:Decrypt` makes every deletion fail, silently), the
  Encore runtime losing its bucket connection mid-loop. On real S3 a delete of a missing key is a
  204 success, so "not found" is not a normal trigger there.
- **Per call**, rare. **Per pass**, not rare enough: erasure makes about six bucket calls per file
  (2.2 step 3), serially, for an academy with thousands of files; a 0.1% transient failure rate
  would leave several orphans per large academy. Four of the six calls are for keys that normally do
  not exist, so the author swallowed all errors to keep the loop quiet; that is also why a real
  failure is invisible.
- **Systemic outages are the worst case**: a permission regression makes 100% fail, every
  retention and erasure path reports success, and the first sign is a bucket that never shrinks.
- Exposure is highest on the child-safety paths (2.1, 2.4) and erasure (2.2), exactly the ones with
  written promises.

Before the fix, count the orphans: list `care-files` by tenant prefix and compare with `files.object_key`
(read only, on staging first). That gives the real number and a clean-up list. Needs the owner (AWS
access).

## 6. Proposed fix (HIGH RISK)

Principle: the key must outlive the row until the object is confirmed gone, and a failure must be
retried and visible, never swallowed. Two parts, plus a one-line fix.

### 6.1 One shared cleanup path

A new module `services/platform/files/object-cleanup.ts`:

- `removeObjectsStrict(bucket, keys)`: deletes each key, treats `ObjectNotFound` as done, and returns
  the list of keys that failed with the error name (never the message; no PII).
- Used by `removeOwnedFiles`, `removeVariants`, `videoStorage().remove` (made to return or throw
  failures instead of logging), the export purge and quarantine.

### 6.2 Record the intent in the same transaction as the row delete (outbox)

New table `object_cleanup` (section 6.5). In `removeOwnedFiles`, in the same `withTenant`
transaction that `nativeDelete`s the rows, insert one `object_cleanup` row per object key (original,
variants, video parts, `brand-assets` copy if `brand_logo`). `enqueueScan` already does exactly this
with an `em` argument (`scan.ts:196-209`), so a global table written from inside a tenant transaction
has a precedent. Then, after the commit, try the deletions; each success deletes its
`object_cleanup` row. A failure leaves the row for the sweep.

Why this order and not "delete objects first, row after": the row delete is what stops readers
(`downloadUrl` needs a row), so it should happen first and fail closed for reads; the cleanup row
guarantees the object follows. The strict-only approach used for `staff_official_photo` keeps the row
visible and downloadable by its readers while the object cannot be deleted, and relies on each owner
having a retry. Most owners do not (2.1 table), so strict-only for every purpose would turn a bucket
outage into undeletable user-visible state and unhandled errors in nine services.

### 6.3 A sweep, an audit line and an alert

- Hourly `CronJob("files-object-cleanup")` (beside `files-export-purge`): read due rows from
  `object_cleanup` across tenants (`withGlobal`), retry with backoff (`next_attempt_at`: 5 min, 15 min,
  1 h, 6 h, then daily), delete the row on success, count `attempts`.
- At attempt 5, once, write an audit line through `recordSystemAudit(tenantId, "File cleanup", {
  action: "file.object_cleanup_stuck", ... dedupeKey: "file.object_cleanup_stuck:<id>" })` (audit
  is kept through erasure, and carries the object key and attempts, never a file name) and a `warn`
  with the count. Alerting on any row older than 24 hours is the operator's early signal for a
  permissions regression.
- Optional: one success audit line per erasure with the counts (`removed`, `retried`).

### 6.4 Per-path changes

1. **Erasure (`erasure.ts`)**: stop swallowing. Treat `ObjectNotFound` as done; any other error
   throws before `handleTenantErasure`, so no receipt is published, the academy stays `erasing`
   and Pub/Sub redelivers (the pass is already idempotent). Reduce noise by trying `brand-assets`
   only for `brand_logo` rows. After the row-key pass, list the academy's whole `<tenant uuid>/`
   prefix in both buckets and delete what is left (this also cleans orphans from earlier failures
   and the no-row cases in 2.6); throw if the final listing is not empty. `removePrefix` stops
   swallowing and returns failures.
2. **Export purge (`exports.ts:69-75`)**: swallow `ObjectNotFound` only. On any other error leave
   the row and the `export_expiry` entry and `continue`, which is what the comment on line 68
   already promises. This needs no new table and could ship first.
3. **`removeOwnedFiles`**: as 6.2. Keep `staff_official_photo` strict (its owner relies on the
   throw) or fold it into the outbox once its tests are ported; leave it alone in the first
   release.
4. **Video purges (2.4)**: `purgeMatchVideo`, `purgeSkillClip` and `removePending` record part keys
   in `object_cleanup` in the same transaction as their `nativeDelete`.
5. **Quarantine (`scan.ts`)**: on a failed object removal do not `dequeueScan`; let the replay
   described in the `settle` comment retry, or record in `object_cleanup`.
6. **Demo and review purges**: record the files' keys in `object_cleanup` before `purgeAllRows` runs
   for the production review tenant only; elsewhere keep today's behaviour (leave a note in the demo
   runbook).

### 6.5 Migration

`services/platform/files/migrations/9_object_cleanup.up.sql` (next number after
`8_file_reuse.up.sql`; new file, never edit an applied one):

```sql
-- files: object keys whose bucket deletion failed or is still to do. Global by design, like
-- scan_queue and export_expiry: bucket, object key and tenant uuid only, no name, uploader or content.
CREATE TABLE object_cleanup (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket          text NOT NULL CHECK (bucket IN ('care-files', 'brand-assets')),
  object_key      text NOT NULL,
  tenant_id       uuid NOT NULL,
  reason          text NOT NULL,          -- removed_owned | erasure | export_expired | quarantine | video_purge
  attempts        int  NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error      text NULL,              -- error class name only
  stuck_audited   boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bucket, object_key)
);
CREATE INDEX object_cleanup_due_idx ON object_cleanup (next_attempt_at);
```

It is global (no RLS), like the two queue tables, so the `files` PII table in `AGENTS.md` gets one
new row ("object key and tenant uuid, internal"), and the field-class registries
(`field-classes.ts`, `docs/privacy/field-classes.json`) must be checked for whether the queue tables
are listed there (I did not confirm). It is the object key, which includes the tenant uuid
and file uuid: not personal data, and the same shape the existing queues already hold. The tenant
erasure handler must also delete this table's rows for the erased tenant after the objects are
confirmed gone (add `object_cleanup: "tenant_id"` to `globalTables` next to `scan_queue`,
`erasure.ts:60-62`). No isolation test is required for a table without tenant data, but a note
in the migration test states why.

### 6.6 Tests that would prove it

Tests can already force a bucket failure: `vi.spyOn(careFiles, "remove").mockRejectedValue(...)`
(`staff-photo-purpose.test.ts:119, 144`). New and changed tests, all in `services/platform/files/`:

1. `removeOwnedFiles`, bucket fails, non-strict purpose: row gone, readers get `not_found`, one
   `object_cleanup` row exists per key (original and variants), result `removed` is correct.
2. Same, then bucket recovers and the sweep runs: object removed, `object_cleanup` row gone,
   second sweep is a no-op.
3. Sweep with a still-failing bucket: `attempts` rises, `next_attempt_at` backs off, the audit line
   `file.object_cleanup_stuck` is written once (dedupe) at the threshold.
4. Transaction rolled back after the cleanup insert: no `object_cleanup` row and no object touched.
5. `ObjectNotFound` counts as removed; any other error name is a failure.
6. Erasure, bucket fails on one file: the handler throws, no `tenant-erasure-handled` receipt, rows
   and `scan_queue` untouched (the redelivery still has the keys); after the bucket recovers, a
   redelivery completes and the receipt is published. Extend `erasure.test.ts`.
7. Erasure with an orphan under the tenant prefix and no row: removed by the prefix pass; another
   tenant's keys and prefix are never touched (the cross-tenant case).
8. Export purge, bucket fails: row and `export_expiry` stay; next sweep with a working bucket removes
   all three.
9. Video purges record part keys; a failing part leaves a cleanup row, not a silent loss.
10. Quarantine: failed removal does not dequeue; replay removes it.
11. `brand_logo` removal clears the `brand-assets` copy or records it.
12. Migration test: `object_cleanup` exists, has the unique key and the index (extend
    `migrations.test.ts`).

Plus a contract check in the callers' own tests only where behaviour changes (none expected: the
`removeOwnedFiles` wire answer is unchanged).

## 7. Risk

HIGH RISK: this edits retention and data-deletion code on the paths for children's media, account
erasure and tenant erasure, and adds a table. What can go wrong:

- **A bug that deletes too much.** The prefix pass in erasure lists a whole prefix. A wrong
  prefix (for example a missing trailing slash, so `<uuid>` also matches `<uuid>2…`) would delete
  another tenant's objects. Use the exact `<tenant uuid>/` prefix, assert the tenant uuid format first,
  and give it its own cross-tenant test (test 7).
- **Erasure that never finishes.** Making erasure throw means a permanent bucket fault (a bad
  IAM policy) now stops an academy from reaching `erased`, where today it falsely completes. That is the
  intent, but it needs the runbook line and the alert (6.3) so an operator sees it; cap the retries
  and escalate rather than loop silently.
- **A hidden read dependency on the row.** A row deleted before its object means a window where the
  object exists with no row. Section 4 covers who can read in that window (nobody through the
  product); the sweep keeps it short.
- **Double deletion races.** Two sweeps removing the same key: harmless (idempotent, unique key),
  but use `FOR UPDATE SKIP LOCKED` on the due read.
- **Migration on a live table** is additive only (new table); no existing data touched.
- **Strict staff-photo behaviour** must not regress; its tests (`staff-photo-purpose.test.ts`) stay
  green and are not edited.

Rollout in four steps, each its own commit and review, in this order: (1) the export-purge
one-liner and the erasure change (no new table), (2) migration 9 plus the shared helper and the sweep,
dark (writes the table, sweep logs only), (3) `removeOwnedFiles`, video purges and quarantine switch
to it, (4) the demo and review purge and the read-only orphan count on staging. Run the orphan
count (section 5) before step 1 and after step 4, and compare.

## 8. Owner decisions and open points

- Yes to the outbox (6.2) or to strict-everywhere (simpler, undeletable state on an outage)? Recommended:
  the outbox.
- Orphan audit on staging and production (needs AWS access, read only, owner or the build lane).
- Confirm the deployed `care-files` lifecycle and versioning, which sets how long an orphan can survive.
- A policy line in `docs/policies/tenant-erasure.md` ("an academy reaches `erased` only after its
  objects are confirmed gone; a failure keeps it `erasing`") once step 1 ships.
- Not in this change: a customer-facing statement, and the signed-URL TTL (5 minutes), which stays.
