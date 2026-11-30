-- workforce: shift handover notes (ACA-1507, flag `workforce.handover`, off everywhere).
--
-- At clock-out a staff member leaves the next person a handover: four checks (keys returned,
-- pickups all done, an issue to report, equipment back in store) and a short note. Tenant-owned
-- (RLS ENABLE + FORCE, the same tenant policy and migration bypass as migration 1). One handover
-- per person per shift. Kept 90 days (`expires_at`), then deleted by the daily purge. The note
-- never holds a child's health (the server refuses one that names it; that is an incident report).
CREATE TABLE workforce_handovers (
  id               uuid PRIMARY KEY,                -- who_…
  tenant_id        uuid NOT NULL,
  shift_id         uuid NULL REFERENCES workforce_shifts (id) ON DELETE SET NULL,
  venue_id         uuid NULL,                       -- res_…, the shift's venue when handed over
  from_staff_id    uuid NULL,                       -- usr_…, the author; the row goes on their erasure
  to_staff_id      uuid NULL,                       -- usr_…, the next person; null = the venue's next shift
  clock_event_id   uuid NULL REFERENCES workforce_clock_events (id) ON DELETE SET NULL,
  keys_returned    boolean NOT NULL,
  pickups_done     boolean NOT NULL,
  issue_reported   boolean NOT NULL,
  equipment_back   boolean NOT NULL,
  note             text NULL,
  created_at       timestamptz NOT NULL,
  expires_at       timestamptz NOT NULL,
  read_at          timestamptz NULL,
  read_by          uuid NULL,                       -- usr_…, the recipient who read it
  CONSTRAINT workforce_handover_note_chk CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 1000),
  CONSTRAINT workforce_handover_expiry_chk CHECK (expires_at > created_at),
  CONSTRAINT workforce_handover_read_chk CHECK (read_by IS NULL OR read_at IS NOT NULL),
  CONSTRAINT workforce_handover_self_chk CHECK (
    to_staff_id IS NULL OR from_staff_id IS NULL OR to_staff_id <> from_staff_id
  )
);
CREATE UNIQUE INDEX workforce_handovers_one_per_shift_uq
  ON workforce_handovers (tenant_id, shift_id, from_staff_id)
  WHERE shift_id IS NOT NULL AND from_staff_id IS NOT NULL;
CREATE INDEX workforce_handovers_tenant_idx ON workforce_handovers (tenant_id);
CREATE INDEX workforce_handovers_tenant_to_idx ON workforce_handovers (tenant_id, to_staff_id, created_at);
CREATE INDEX workforce_handovers_tenant_from_idx ON workforce_handovers (tenant_id, from_staff_id, created_at);
CREATE INDEX workforce_handovers_tenant_created_idx ON workforce_handovers (tenant_id, created_at);
CREATE INDEX workforce_handovers_expires_idx ON workforce_handovers (expires_at);

ALTER TABLE workforce_handovers ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce_handovers FORCE ROW LEVEL SECURITY;
CREATE POLICY workforce_handovers_tenant_isolation ON workforce_handovers
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY workforce_handovers_migration_bypass ON workforce_handovers
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Member account erasure: the academies holding records about one account now include handovers
-- (written, received or read). Migration 6's body (migrations 1, 2, 4 and 6: assignments, swaps,
-- availability, leave, clock events, duty tasks, bound phones, presence challenges and proofs)
-- plus one more union; dropping any of them would leave that person's rows behind in an academy
-- where those are all they hold. Tenant ids only, as in migration 1.
CREATE OR REPLACE FUNCTION workforce_tenants_of_user(uid uuid) RETURNS SETOF uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(DISTINCT t.tenant_id) INTO ids FROM (
    SELECT tenant_id FROM workforce_assignments WHERE staff_id = uid OR assigned_by = uid
    UNION SELECT tenant_id FROM workforce_swaps
           WHERE from_staff_id = uid OR to_staff_id = uid OR responded_by = uid OR decided_by = uid
    UNION SELECT tenant_id FROM workforce_availability WHERE staff_id = uid
    UNION SELECT tenant_id FROM workforce_leave_requests WHERE staff_id = uid OR decided_by = uid
    UNION SELECT tenant_id FROM workforce_leave_balances WHERE staff_id = uid OR set_by = uid
    UNION SELECT tenant_id FROM workforce_clock_events WHERE staff_id = uid OR entered_by = uid
    UNION SELECT tenant_id FROM workforce_tasks WHERE staff_id = uid OR done_by = uid
    UNION SELECT tenant_id FROM workforce_devices WHERE staff_id = uid OR decided_by = uid
    UNION SELECT tenant_id FROM workforce_presence_challenges WHERE staff_id = uid
    UNION SELECT tenant_id FROM workforce_presence_proofs WHERE staff_id = uid OR recorded_by = uid
    UNION SELECT tenant_id FROM workforce_handovers
           WHERE from_staff_id = uid OR to_staff_id = uid OR read_by = uid
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;

-- The daily purge: which academies hold handovers past their 90 days. Tenant ids only, read
-- under the bypass for this one statement; the purge then deletes inside each academy's own RLS
-- context (`withTenant`). Application code never sets `app.bypass_rls`.
CREATE OR REPLACE FUNCTION workforce_handover_tenants_due(due timestamptz) RETURNS SETOF uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(DISTINCT tenant_id) INTO ids FROM workforce_handovers WHERE expires_at <= due;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;
