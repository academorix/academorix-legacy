-- workforce: staff status (ACA-1837). Tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass).
--
-- Why number 9 (re-cut onto train 22d, ACA-1837; written as 2 on its first build): the base carries
-- 1 to 6, the shift handover (ACA-1507) 7 and 8 just below it, and no other branch claims 9.
-- Staging has applied 1; the deployed production tree holds 1. A number already applied on staging
-- or production is never reused (Encore skips a migration at or below the applied version).
--
-- workforce_staff_status: one row per staff member and academy (unique), holding
--   * the status WORD the person shows now (one of four closed words, never free text, never a place)
--     with the instant it was set and the instant it clears itself (`clears_at`, always after `set_at`).
--     A word past `clears_at` is not shown anywhere (every read ignores it) and the scheduled sweep
--     removes it; no word means all three columns are NULL.
--   * the person's own choice to have a status worked out from the schedule and the clock-in
--     (`auto_from_schedule`, default off). Nothing computed is stored.
-- Never kept: a venue, a pitch, a session, a shift, a coordinate. A row is deleted when the account is
-- erased. `staff_id` is a user id (usr_…, no cross-service foreign key).

CREATE TABLE workforce_staff_status (
  id                 uuid PRIMARY KEY,              -- wss_…
  tenant_id          uuid NOT NULL,
  staff_id           uuid NOT NULL,                 -- usr_…
  word               text NULL,
  set_at             timestamptz NULL,
  clears_at          timestamptz NULL,
  auto_from_schedule boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL,
  updated_at         timestamptz NOT NULL,
  version            integer NOT NULL DEFAULT 1,
  CONSTRAINT workforce_staff_status_uq UNIQUE (tenant_id, staff_id),
  CONSTRAINT workforce_staff_status_word_chk
    CHECK (word IS NULL OR word IN ('on_the_pitch','in_a_session','off_today','at_a_tournament')),
  CONSTRAINT workforce_staff_status_shape_chk CHECK (
    (word IS NULL AND set_at IS NULL AND clears_at IS NULL)
    OR (word IS NOT NULL AND set_at IS NOT NULL AND clears_at IS NOT NULL AND clears_at > set_at)
  )
);
CREATE INDEX workforce_staff_status_tenant_idx ON workforce_staff_status (tenant_id);
CREATE INDEX workforce_staff_status_tenant_clears_idx
  ON workforce_staff_status (tenant_id, clears_at) WHERE word IS NOT NULL;

ALTER TABLE workforce_staff_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce_staff_status FORCE ROW LEVEL SECURITY;
CREATE POLICY workforce_staff_status_tenant_isolation ON workforce_staff_status
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY workforce_staff_status_migration_bypass ON workforce_staff_status
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Member account erasure: migration 7's body (migrations 1, 2, 4, 6 and 7: assignments, swaps,
-- availability, leave, clock events, duty tasks, bound phones, presence challenges and proofs,
-- handovers) plus one more union, an academy that holds a status row about the person. Dropping any
-- of them would leave that person's rows behind in an academy where those are all they hold. Still
-- tenant ids only; the bypass is on for this one statement and off before it returns
-- (`SET search_path` pinned: the function runs with the bypass on).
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
    UNION SELECT tenant_id FROM workforce_staff_status WHERE staff_id = uid
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;

-- The scheduled sweep: which academies hold a status word past its `clears_at`, or a row holding
-- nothing (no word, no automatic choice). Tenant ids only (no row, no name, no word); the sweep then
-- enters each academy under its own RLS context.
CREATE OR REPLACE FUNCTION workforce_status_expired_tenants(cutoff timestamptz) RETURNS SETOF uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(DISTINCT tenant_id) INTO ids
    FROM workforce_staff_status
   WHERE (word IS NOT NULL AND clears_at <= cutoff)
      OR (word IS NULL AND auto_from_schedule = false);
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;
