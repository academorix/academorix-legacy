-- scheduling: session bookings (spec 058 E.11). A session can take bookings (`bookable`) up to
-- an optional seat limit (`capacity`; NULL = no limit). `bookSession` locks the session row
-- (FOR UPDATE), counts the live bookings and inserts, so the last seat goes to exactly one
-- caller. Funding (credits / allowance) is commerce's and joins in spec 058 E.10.
-- Tenant isolation: session_bookings is tenant-owned (RLS ENABLE + FORCE, policy on
-- app.tenant_id; template: @academorix/db tenantTableSql) and sits on the session's team node.

ALTER TABLE events ADD COLUMN capacity int NULL;
ALTER TABLE events ADD COLUMN bookable boolean NOT NULL DEFAULT false;

CREATE TABLE session_bookings (
  id                 uuid PRIMARY KEY,                -- sbk_…
  tenant_id          uuid NOT NULL,
  scope_id           uuid NOT NULL,                   -- the session's team node
  scope_path         ltree NOT NULL,
  event_id           uuid NOT NULL,                   -- evt_…
  athlete_id         uuid NOT NULL,                   -- ath_…
  status             text NOT NULL,                   -- booked | cancelled
  cancel_reason      text NULL,
  idempotency_key    text NOT NULL,                   -- the booking's key: a retried book resumes
  booked_by          uuid NOT NULL,                   -- usr_…
  cancelled_by       uuid NULL,                       -- usr_…
  created_at         timestamptz NOT NULL,
  cancelled_at       timestamptz NULL
);
CREATE UNIQUE INDEX session_bookings_key_idx ON session_bookings (tenant_id, idempotency_key);
-- One live booking per athlete per session (a cancelled one can be booked again).
CREATE UNIQUE INDEX session_bookings_live_idx ON session_bookings (event_id, athlete_id)
  WHERE status = 'booked';
CREATE INDEX session_bookings_event_idx ON session_bookings (event_id, status);

-- session_bookings: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS session_bookings_tenant_idx ON session_bookings (tenant_id);
CREATE INDEX IF NOT EXISTS session_bookings_scope_path_gist ON session_bookings USING GIST (scope_path);
ALTER TABLE session_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_bookings FORCE ROW LEVEL SECURITY;
CREATE POLICY session_bookings_tenant_isolation ON session_bookings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY session_bookings_migration_bypass ON session_bookings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
