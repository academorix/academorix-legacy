-- Staff assignments and transfers (row 2.13, M8, gap audit G4 / blueprint §9.1).
-- staff_assignments: a staff member's effective-dated branch + role history (never overlapping;
-- closed, never deleted). staff_transfers: branch-to-branch requests, requested → approved →
-- completed (or rejected / cancelled); approved transfers whose date has come are completed by
-- the `tenancy-staff-transfer-sweep` cron. The branch is a scope node owned by this service, so
-- rows carry its id and the path is read from `scopes` (no denormalised copy to follow on moves).
-- PII: none beyond ids; `reason` / `decision_note` are free text written by staff.

CREATE TABLE staff_assignments (
  id               uuid PRIMARY KEY,             -- UUIDv7; public id sas_…
  tenant_id        uuid NOT NULL,
  staff_id         uuid NOT NULL,                -- stf_… (structure_staff)
  branch_scope_id  uuid NOT NULL,                -- the branch scope node
  role             text NOT NULL,
  effective_from   date NOT NULL,
  effective_to     date,                         -- inclusive; null while open
  transfer_id      uuid,                         -- stx_… that opened it
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE INDEX staff_assignments_staff_idx ON staff_assignments (tenant_id, staff_id, effective_from);
CREATE UNIQUE INDEX staff_assignments_one_open ON staff_assignments (tenant_id, staff_id)
  WHERE effective_to IS NULL;

CREATE TABLE staff_transfers (
  id                   uuid PRIMARY KEY,         -- UUIDv7; public id stx_…
  tenant_id            uuid NOT NULL,
  staff_id             uuid NOT NULL,
  from_assignment_id   uuid NOT NULL,
  from_branch_scope_id uuid NOT NULL,
  to_branch_scope_id   uuid NOT NULL,
  role                 text NOT NULL,
  effective_on         date NOT NULL,
  reason               text NOT NULL,
  status               text NOT NULL,            -- requested | approved | rejected | completed | cancelled
  requested_by         uuid NOT NULL,
  requested_at         timestamptz NOT NULL,
  decided_by           uuid,
  decided_at           timestamptz,
  decision_note        text,
  completed_at         timestamptz
);
CREATE INDEX staff_transfers_staff_idx ON staff_transfers (tenant_id, staff_id);
CREATE INDEX staff_transfers_due_idx ON staff_transfers (tenant_id, effective_on) WHERE status = 'approved';
CREATE UNIQUE INDEX staff_transfers_one_open ON staff_transfers (tenant_id, staff_id)
  WHERE status IN ('requested', 'approved');

-- Global by design: tenant ids + due dates for the sweep. No tenant data.
CREATE TABLE staff_transfer_schedule (
  tenant_id uuid PRIMARY KEY,
  due_on    date NOT NULL
);

ALTER TABLE staff_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_assignments FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_assignments_tenant_isolation ON staff_assignments
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY staff_assignments_migration_bypass ON staff_assignments
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE staff_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_transfers FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_transfers_tenant_isolation ON staff_transfers
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY staff_transfers_migration_bypass ON staff_transfers
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
