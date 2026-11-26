-- files: object keys whose bucket deletion failed or is still to do (C-12, docs/plans/c12-file-
-- deletion-failures-2026-11-17.md section 6.5). The key must outlive its `files` row until the
-- object is confirmed gone: a caller records the keys here in the same transaction that deletes
-- the row, then tries the removal; a failure leaves the entry for the hourly sweep
-- (`object-cleanup.ts`), which retries with backoff, deletes the entry on success and, at the
-- fifth failed attempt, writes one `file.object_cleanup_stuck` audit line. Like `scan_queue` and
-- `export_expiry`, the sweep reads it across tenants, so it is global by design: bucket, object
-- key (<tenant uuid>/<file uuid>...) and tenant uuid only — no name, uploader or content;
-- `last_error` holds an error class name, never a message. No tenant data readable through a
-- request, so no RLS and no isolation test; tenant erasure deletes the tenant's entries after the
-- objects are confirmed gone.

CREATE TABLE object_cleanup (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket          text NOT NULL CHECK (bucket IN ('care-files', 'brand-assets')),
  object_key      text NOT NULL,
  tenant_id       uuid NOT NULL,
  reason          text NOT NULL,                      -- removed_owned | erasure | export_expired | quarantine | video_purge
  attempts        int  NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error      text NULL,                          -- error class name only
  stuck_audited   boolean NOT NULL DEFAULT false,     -- the stuck audit line was written
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bucket, object_key)
);
CREATE INDEX object_cleanup_due_idx ON object_cleanup (next_attempt_at);
