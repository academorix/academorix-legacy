-- iam: staff under 18 and volunteers (ACA-1372, CTO ruling 27 Nov, final 2 Dec).
--
-- The member's standing in an academy, kept with their grants version so the resolve path reads
-- it in the one PK read it already makes (`resolveGrants`): a volunteer, or the day they turn 18
-- (adult_on, YYYY-MM-DD; never a date of birth). While either applies, their grants lose every
-- medical, safeguarding and payroll permission on every request, whatever role they hold
-- (platform/service-kit/staff-limits.ts). Written only by `setStaffLimits` (internal; care/safety
-- pushes the standing `safety.manage` recorded), which bumps the version so a cached entry stops
-- matching. Existing rows default to no limits. Tenant-owned: the table's RLS (ENABLE + FORCE)
-- already covers the new columns.
ALTER TABLE grant_versions ADD COLUMN IF NOT EXISTS volunteer boolean NOT NULL DEFAULT false;
ALTER TABLE grant_versions ADD COLUMN IF NOT EXISTS adult_on text NULL
  CONSTRAINT grant_versions_adult_on_check CHECK (adult_on IS NULL OR adult_on ~ '^\d{4}-\d{2}-\d{2}$');
