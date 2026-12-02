-- Staff under 18 and volunteers (ACA-1372, CTO ruling 27 Nov, final 2 Dec; flag `safety.staffStanding`).
--
--   staff_standing  one row per staff member the academy recorded: whether they volunteer, and the
--                   day they turn 18 while that is still ahead (adult_on, YYYY-MM-DD). The date of
--                   birth itself is never kept. No row = an adult employee. Written by
--                   `safety.manage` only (`PUT /safety/staff/:staffId/standing`); read by the vetting
--                   gate (`staffClearance` canLead), the session start and the safeguarding case
--                   reads. Tenant-owned: RLS ENABLE + FORCE with the tenant policy and the migration
--                   bypass, as every safety table. Kept on member erasure, as credentials are (it
--                   only ever narrows access); removed with the academy on tenant erasure.
CREATE TABLE staff_standing (
  staff_id    uuid PRIMARY KEY,                -- stf_…
  tenant_id   uuid NOT NULL,
  volunteer   boolean NOT NULL DEFAULT false,
  adult_on    text NULL,
  updated_by  uuid NULL,                       -- usr_…
  updated_at  timestamptz NOT NULL,
  CONSTRAINT staff_standing_adult_on_check CHECK (adult_on IS NULL OR adult_on ~ '^\d{4}-\d{2}-\d{2}$')
);
CREATE INDEX staff_standing_tenant_idx ON staff_standing (tenant_id);

ALTER TABLE staff_standing ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_standing FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_standing_tenant_isolation ON staff_standing
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY staff_standing_migration_bypass ON staff_standing
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
