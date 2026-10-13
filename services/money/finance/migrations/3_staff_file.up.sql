-- The staff file (spec 056 §13, Staff 360 / Coach 360): HR documents (passport, visa, CV,
-- contract, certificates — number kept as the last 4 only, the scan is a private `staff_document`
-- file), experience (career history), benefits (insurance, flights, annual leave, housing … —
-- D13: payroll scope) and achievements / milestones. Academy-level records keyed by the staff
-- member (tenancy owns the staff record; no FK across databases). Archive, never delete.
-- Tenant isolation: RLS ENABLE + FORCE on every table below.

CREATE TABLE staff_documents (
  id           uuid PRIMARY KEY,                 -- sdo_…
  tenant_id    uuid NOT NULL,
  staff_id     uuid NOT NULL,                    -- stf_…
  kind         text NOT NULL,                    -- passport | visa | work_permit | emirates_id | cv | contract | certificate | other
  title        text NOT NULL,
  number_last4 text NULL,                        -- PII: last 4 characters only
  issued_on    date NULL,
  expires_on   date NULL,
  file_id      uuid NULL,                        -- fil_… (purpose staff_document)
  archived     boolean NOT NULL,
  recorded_by  uuid NOT NULL,
  updated_at   timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS staff_documents_tenant_staff_idx ON staff_documents (tenant_id, staff_id);
ALTER TABLE staff_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_documents_tenant_isolation ON staff_documents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY staff_documents_migration_bypass ON staff_documents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE staff_experience (
  id           uuid PRIMARY KEY,                 -- sxp_…
  tenant_id    uuid NOT NULL,
  staff_id     uuid NOT NULL,
  organisation text NOT NULL,
  role         text NOT NULL,
  starts_on    date NOT NULL,
  ends_on      date NULL,                        -- null = current
  summary      text NOT NULL,
  archived     boolean NOT NULL,
  recorded_by  uuid NOT NULL,
  updated_at   timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS staff_experience_tenant_staff_idx ON staff_experience (tenant_id, staff_id);
ALTER TABLE staff_experience ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_experience FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_experience_tenant_isolation ON staff_experience
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY staff_experience_migration_bypass ON staff_experience
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE staff_benefits (
  id           uuid PRIMARY KEY,                 -- sbf_…
  tenant_id    uuid NOT NULL,
  staff_id     uuid NOT NULL,
  kind         text NOT NULL,                    -- health_insurance | life_insurance | flights | annual_leave | housing | transport | education | other
  provider     text NOT NULL,
  currency     text NOT NULL,
  annual_minor bigint NULL,                      -- yearly value / cost to the academy
  quantity     integer NULL,                     -- leave days, return flights per year
  renews_on    date NULL,
  notes        text NOT NULL,
  CONSTRAINT staff_benefits_amount CHECK (annual_minor IS NULL OR annual_minor >= 0),
  archived     boolean NOT NULL,
  recorded_by  uuid NOT NULL,
  updated_at   timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS staff_benefits_tenant_staff_idx ON staff_benefits (tenant_id, staff_id);
ALTER TABLE staff_benefits ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_benefits FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_benefits_tenant_isolation ON staff_benefits
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY staff_benefits_migration_bypass ON staff_benefits
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE staff_achievements (
  id           uuid PRIMARY KEY,                 -- sac_…
  tenant_id    uuid NOT NULL,
  staff_id     uuid NOT NULL,
  kind         text NOT NULL,                    -- achievement | milestone
  title        text NOT NULL,
  achieved_on  date NOT NULL,
  details      text NOT NULL,
  team_id      uuid NULL,                        -- tea_… when it belongs to a team
  archived     boolean NOT NULL,
  recorded_by  uuid NOT NULL,
  updated_at   timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS staff_achievements_tenant_staff_idx ON staff_achievements (tenant_id, staff_id);
ALTER TABLE staff_achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_achievements FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_achievements_tenant_isolation ON staff_achievements
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY staff_achievements_migration_bypass ON staff_achievements
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
