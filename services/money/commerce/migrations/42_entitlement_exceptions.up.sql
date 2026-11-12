-- Spec 058 Phase 1c (row 15.18): the exceptions queue beside the extras (E.28, E.31).
--
--   attendance_conflict     two devices recorded different marks for one athlete and session, or a
--                           mark arrived after the register was confirmed (attendance publishes
--                           `attendance-conflict-detected`). Key `conflict:<event>:<athlete>`.
--   unresolved_reservation  a reservation still waiting 24 h after its session ended with no
--                           register (the sweeper). Key `unresolved:<booking>`.
--
-- One row per fact (UNIQUE key): a second device, a replay or a rerun adds nothing. Ids, marks and
-- codes only — no names; the staff reason is mirrored to the audit log.
--
-- Tenant isolation: tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id; template
-- @academorix/db tenantTableSql); covered by migrations.test.ts (RLS state of every table).

CREATE TABLE entitlement_exceptions (
  id                 uuid PRIMARY KEY,                 -- eex_…
  tenant_id          uuid NOT NULL,
  exception_key      text NOT NULL,
  kind               text NOT NULL CHECK (kind IN ('attendance_conflict', 'unresolved_reservation')),
  athlete_id         uuid NOT NULL,                    -- ath_…
  session_id         uuid NOT NULL,                    -- evt_…
  booking_id         uuid NULL,                        -- sbk_… (unresolved_reservation)
  -- attendance_conflict: the mark the register kept and the one that arrived late / differed.
  kept_status        text NULL CHECK (kept_status IS NULL OR kept_status IN ('present', 'late', 'absent', 'excused')),
  incoming_status    text NULL CHECK (incoming_status IS NULL OR incoming_status IN ('present', 'late', 'absent', 'excused')),
  -- How many times the fact arrived (a third device, a replay): counted, never a second row.
  occurrences        integer NOT NULL DEFAULT 1 CHECK (occurrences > 0),
  status             text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  resolution         text NULL CHECK (resolution IS NULL OR resolution IN ('keep', 'corrected', 'release', 'forfeit')),
  resolved_by        uuid NULL,                        -- usr_…
  resolved_at        timestamptz NULL,
  resolution_reason  text NULL,                        -- staff text, audit-mirrored; never shown to families
  first_seen_at      timestamptz NOT NULL,
  last_seen_at       timestamptz NOT NULL,
  CONSTRAINT entitlement_exceptions_key UNIQUE (tenant_id, exception_key),
  CONSTRAINT entitlement_exceptions_resolved CHECK (
    (status = 'open' AND resolution IS NULL AND resolved_at IS NULL)
    OR (status = 'resolved' AND resolution IS NOT NULL AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL))
);
CREATE INDEX entitlement_exceptions_status_idx ON entitlement_exceptions (tenant_id, status, first_seen_at);
CREATE INDEX entitlement_exceptions_athlete_idx ON entitlement_exceptions (tenant_id, athlete_id);
CREATE INDEX IF NOT EXISTS entitlement_exceptions_tenant_idx ON entitlement_exceptions (tenant_id);
ALTER TABLE entitlement_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE entitlement_exceptions FORCE ROW LEVEL SECURITY;
CREATE POLICY entitlement_exceptions_tenant_isolation ON entitlement_exceptions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY entitlement_exceptions_migration_bypass ON entitlement_exceptions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- The session window a funding was for, so the sweeper can find reservations whose session ended
-- (filled by the funding engine from the session facts it already receives).
ALTER TABLE booking_fundings ADD COLUMN IF NOT EXISTS session_ends_at timestamptz NULL;
CREATE INDEX IF NOT EXISTS booking_fundings_open_end_idx
  ON booking_fundings (tenant_id, session_ends_at) WHERE status IN ('held', 'reserved');
