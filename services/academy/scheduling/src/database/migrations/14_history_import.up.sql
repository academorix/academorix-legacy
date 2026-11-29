-- scheduling: history import for a migrating academy (backlog J2).
-- `external_id` is the session's id in the old system: the idempotency key of the history import
-- (one session per tenant and external id). `imported_at` marks a session loaded as history —
-- the attendance history import only writes registers for these. No new table: `events` already
-- has RLS ENABLE + FORCE (1_scheduling).

ALTER TABLE events ADD COLUMN external_id text NULL;
ALTER TABLE events ADD COLUMN imported_at timestamptz NULL;
CREATE UNIQUE INDEX events_external_uniq ON events (tenant_id, external_id) WHERE external_id IS NOT NULL;
