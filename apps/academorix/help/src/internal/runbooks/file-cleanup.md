# File cleanup and an erasure that stays `erasing` (C-12)

What deletes stored files, how a failed deletion is retried, and what an operator does when one is stuck. The design is
in `services/platform/files/AGENTS.md` (the `object_cleanup` row) and `apps/academorix/help/src/internal/policies/tenant-erasure.md`.

## How it works

- A deletion that fails is never dropped. The file's row goes; its bucket, object key and academy are kept in
  `object_cleanup` (files database, global table). The hourly `files-object-cleanup` cron retries with backoff
  (5 min, 15 min, 1 h, 6 h, then daily) and deletes the entry once the object is gone. An object already gone counts
  as removed.
- At the platform's `files.cleanup.stuckAttempts` (Ops setting, default 5) an entry is audited once,
  `file.object_cleanup_stuck` (object key and attempts only), and the sweep logs the warning
  `files: object removals are stuck after repeated attempts` with the count.
- Tenant erasure does not use the queue: the files service deletes every object of the academy, then lists the
  academy's prefix in both buckets, and reports its receipt only when nothing is left. A failure throws, so the
  academy stays `erasing` and the event is redelivered.

## The signals (the alert)

1. The warning above, or any `file.object_cleanup_stuck` line in the audit log.
2. Any `object_cleanup` row older than 24 hours:
   `SELECT bucket, count(*), min(created_at), max(attempts), max(last_error) FROM object_cleanup WHERE created_at < now() - interval '24 hours' GROUP BY bucket;`
3. An academy in `erasing` for more than a day after its `erase_after` (`GET /tenancy/close` on that academy, or the
   tenant row's state).

Wiring these three as alerts in the monitoring tool is an operator step (not done in code): page on (1) and (3), a
daily report on (2).

## What to do

1. Read `last_error` (an error class name such as `AccessDenied`, never a message). `AccessDenied` or a similar
   permission error on many rows at once is a bucket policy or credential change: fix the role first; the sweep then
   clears the queue by itself within the backoff.
2. One row failing alone: check that the object exists (`aws s3api head-object` on the bucket and key, read-only).
   If it is already gone, the next sweep removes the row.
3. An academy stuck in `erasing`: fix the cause in step 1, then let Pub/Sub redeliver (the pass is idempotent); do not
   flip the state by hand, and do not delete rows from `object_cleanup` by hand: a row is the only record that an
   object still has to go.
4. Never copy an object key into a ticket or chat beyond what is needed; it names an academy and a file kind.

## Not here

- The read-only orphan count on staging and production (plan `c12-file-deletion-failures-2026-11-17.md`, section 5)
  needs AWS access: the owner or the build lane.
- Demo wipes (`purgeAll`, `purgeSample`, non-production) delete rows only and leave objects by design.
