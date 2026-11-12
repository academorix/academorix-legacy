-- people: guest / tourist athletes (spec 058 E.21). A guest is a visiting child who can book
-- bookable sessions without a roster place, with the guardian's consents on record, until
-- `valid_until`. The athlete row itself is an ordinary athlete (created by the create flow with no
-- enrollment); this table says "this athlete is a guest of this academy, until when, and what the
-- guardian agreed to". Personal data stays in `athletes` / `guardians`; this table holds ids,
-- booleans and a consent text version only.
--
-- Tenant isolation: tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id; template:
-- @academorix/db tenantTableSql); isolation case in guests.test.ts.

CREATE TABLE guest_visits (
  id                uuid PRIMARY KEY,              -- gst_…
  tenant_id         uuid NOT NULL,
  scope_id          uuid NOT NULL,                 -- the branch the guest visits
  scope_path        ltree NOT NULL,
  athlete_id        uuid NOT NULL,                 -- ath_…
  consent_version   text NOT NULL,                 -- the consent text version the guardian accepted
  consent_photo     boolean NOT NULL,              -- photos / video of the child
  consent_medical   boolean NOT NULL,              -- emergency treatment if the guardian can't be reached
  consent_terms     boolean NOT NULL CHECK (consent_terms),  -- the academy's visitor terms
  valid_until       date NOT NULL,                 -- the last day the guest may book
  created_by        uuid NOT NULL,                 -- usr_… (the staff member who registered them)
  created_at        timestamptz NOT NULL,
  CONSTRAINT guest_visits_athlete UNIQUE (tenant_id, athlete_id)
);
CREATE INDEX guest_visits_valid_idx ON guest_visits (tenant_id, valid_until);

CREATE INDEX IF NOT EXISTS guest_visits_tenant_idx ON guest_visits (tenant_id);
CREATE INDEX IF NOT EXISTS guest_visits_scope_path_gist ON guest_visits USING GIST (scope_path);
ALTER TABLE guest_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE guest_visits FORCE ROW LEVEL SECURITY;
CREATE POLICY guest_visits_tenant_isolation ON guest_visits
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY guest_visits_migration_bypass ON guest_visits
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
