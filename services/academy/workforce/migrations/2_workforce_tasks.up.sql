-- workforce: duty tasks (ACA-1339, the workforce contract's `WorkforceTaskWire`, version 1).
-- A checklist item on a shift ("open the store", "set out the cones") or for one staff member on a day.
-- Tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass), as every workforce table.
--
--   workforce_tasks   a duty task: its shift and / or its person, the academy's own title, the local
--                     date it is due, open / done / cancelled and who ticked it
--
-- A task on a shift with no person is for whoever is on the shift (it follows a swap). A task with no
-- shift names its person. The title is the academy's words (1 to 120 characters) and never names a child.

CREATE TABLE workforce_tasks (
  id          uuid PRIMARY KEY,                     -- wtk_…
  tenant_id   uuid NOT NULL,
  shift_id    uuid NULL REFERENCES workforce_shifts (id) ON DELETE CASCADE,
  staff_id    uuid NULL,                            -- usr_…; null on a shift task = whoever is on it
  title       text NOT NULL,
  due_on      date NOT NULL,                        -- local date (academy time zone)
  state       text NOT NULL DEFAULT 'open',
  done_by     uuid NULL,                            -- usr_…; cleared when the account is erased
  done_at     timestamptz NULL,
  created_by  uuid NOT NULL,                        -- usr_…
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL,
  CONSTRAINT workforce_tasks_state_chk CHECK (state IN ('open','done','cancelled')),
  CONSTRAINT workforce_tasks_target_chk CHECK (shift_id IS NOT NULL OR staff_id IS NOT NULL),
  CONSTRAINT workforce_tasks_title_chk CHECK (char_length(title) BETWEEN 1 AND 120),
  CONSTRAINT workforce_tasks_done_chk CHECK ((state = 'done') = (done_at IS NOT NULL))
);
CREATE INDEX workforce_tasks_tenant_idx ON workforce_tasks (tenant_id);
CREATE INDEX workforce_tasks_tenant_due_idx ON workforce_tasks (tenant_id, due_on, id);
CREATE INDEX workforce_tasks_tenant_shift_idx ON workforce_tasks (tenant_id, shift_id);
CREATE INDEX workforce_tasks_tenant_staff_idx ON workforce_tasks (tenant_id, staff_id);

ALTER TABLE workforce_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce_tasks FORCE ROW LEVEL SECURITY;
CREATE POLICY workforce_tasks_tenant_isolation ON workforce_tasks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY workforce_tasks_migration_bypass ON workforce_tasks
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- The member-erasure lookup (migration 1) learns the tasks table: a task names its person or the person
-- who ticked it. Same contract: tenant ids only, the bypass is on for this one statement and off again.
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
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;
