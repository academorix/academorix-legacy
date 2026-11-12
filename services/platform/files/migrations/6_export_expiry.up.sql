-- files: when an export file is removed (row 20.14). A queued export (a report, the ledger
-- journal, a pay run's bank file, the marketing report) is stored as a `files` row with purpose
-- `export`, downloadable only by the member who started it, and kept one day. The purge runs
-- across tenants, so — like `scan_queue` — this queue is global by design: ids and the object
-- key (<tenant uuid>/<file uuid>) only, no name, uploader or content. The file row (and every
-- read of it) stays in the tenant-owned, RLS-forced `files` table.

CREATE TABLE export_expiry (
  object_key  text PRIMARY KEY,                       -- <tenant uuid>/<file uuid>
  tenant_id   uuid NOT NULL,
  file_id     uuid NOT NULL,
  expires_at  timestamptz NOT NULL
);
CREATE INDEX export_expiry_due_idx ON export_expiry (expires_at);
