-- files: the virus-scan work queue (S.62). One row per object waiting for a verdict, from
-- `completeUpload` until a verdict lands (the local scanner, or GuardDuty's tag on the
-- scan-staging copy, read by the sweeper). The sweeper reads it across tenants to re-scan
-- or read the tag and to alert on an overdue verdict, so it is global by design: ids and the
-- object key (<tenant uuid>/<file uuid>) only — no name, uploader or content. The file row (and
-- every read of it) stays in the tenant-owned, RLS-forced `files` table.
-- `files.status` gains `unscannable` (the scanner skipped the object, e.g. a password-protected
-- PDF) beside pending | scanning | clean | infected; `infected` and `unscannable` are both
-- quarantined: the object is removed and the file is never downloadable.

CREATE TABLE scan_queue (
  object_key  text PRIMARY KEY,                       -- <tenant uuid>/<file uuid>
  tenant_id   uuid NOT NULL,
  file_id     uuid NOT NULL,
  queued_at   timestamptz NOT NULL,
  alerted_at  timestamptz NULL                        -- set once the overdue alert fired
);
CREATE INDEX scan_queue_queued_idx ON scan_queue (queued_at);
