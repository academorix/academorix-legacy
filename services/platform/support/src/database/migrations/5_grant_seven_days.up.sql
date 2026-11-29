-- Owner decision P-11 (2026-11-10): a support grant lasts 24 hours by default and 7 days at most.
-- The allowed durations gain 168 hours (7 days); the default lives in the apps
-- (SUPPORT_GRANT_DEFAULT_HOURS) and every session under a grant stays recorded as before.
ALTER TABLE support_grants DROP CONSTRAINT IF EXISTS support_grants_hours_chk;
ALTER TABLE support_grants
  ADD CONSTRAINT support_grants_hours_chk CHECK (hours IN (1, 4, 24, 72, 168));
ALTER TABLE account_grants DROP CONSTRAINT IF EXISTS account_grants_hours_chk;
ALTER TABLE account_grants
  ADD CONSTRAINT account_grants_hours_chk CHECK (hours IN (1, 4, 24, 72, 168));
