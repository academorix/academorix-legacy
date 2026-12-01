-- Demo verification marks for the academy website (sites revamp wave 10, 16 Nov 2026). Number 38:
-- 36 is site_widget_connect; re-check at merge.
--
-- site_demo_marks: the stand-in for the platform's verification source in NON-PRODUCTION only. The
-- demo seed (services/platform/identity/tenancy/src/database/seeders/dev-seed-website-marks.seeder.ts) records which demo academies are
-- verified, on which day, and which of their coaches are, so the local and staging sites show the
-- marks the boards draw. Production never reads or writes it: the default source returns no marks
-- until the verification service registers one (services/platform/service-kit/site-marks-source.ts).
--   subject      'academy' or a staff ref (`stf_…`) of a coach
--   verified     verified now or not
--   checked_on   the academy row's last-checked day; null for a coach and for an unverified academy
--
-- Personal data: none (a staff ref and a yes or no; never a document, licence or check result).
-- Tenant-owned: RLS ENABLE + FORCE with the tenant policy (template: tenantTableSql).
CREATE TABLE site_demo_marks (
  tenant_id   uuid NOT NULL,
  subject     text NOT NULL CHECK (subject = 'academy' OR subject ~ '^stf_[A-Za-z0-9]{6,40}$'),
  verified    boolean NOT NULL,
  checked_on  date NULL,
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, subject),
  CHECK (checked_on IS NULL OR (subject = 'academy' AND verified))
);

ALTER TABLE site_demo_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_demo_marks FORCE ROW LEVEL SECURITY;
CREATE POLICY site_demo_marks_tenant_isolation ON site_demo_marks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_demo_marks_migration_bypass ON site_demo_marks
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
