-- ACA-2769 (SAFEGUARDING): a guardian who loses their link to a child loses every way to get the
-- child released.
--
--   pickup_authorisations.suspended_at  a person the guardian ADDED (non-guardian rows) is suspended
--                       when that guardian's link ends (removed, suspended, erased): off the desk
--                       list, codes refused, photo not served, until a remaining guardian confirms
--                       them again (one step per person, audited with ids only). Kept, not deleted.
--   guardian_link_versions  the last `guardian-linked` seq applied per child and guardian (people's
--                       commit-ordered `athletes.facts_seq`): an older or equal event is ignored, so
--                       a stale "linked" can't re-link a removed guardian or un-revoke their own
--                       pickup row; `linked = false` is the tombstone an add-only snapshot respects.
--                       No athlete foreign key: an "unlinked" arriving before the athlete still
--                       counts. Ids, a number and a flag only.
--   pickup_codes_issuer_live_idx  cancelling a removed guardian's live codes reads by issuer.
--
-- RLS: guardian_link_versions is tenant-owned: ENABLE + FORCE with the tenant policy and the
-- migration bypass, as every safety table. pickup_authorisations keeps its policies; one column.
ALTER TABLE pickup_authorisations ADD COLUMN IF NOT EXISTS suspended_at timestamptz NULL;

CREATE TABLE guardian_link_versions (
  tenant_id  uuid NOT NULL,
  athlete_id uuid NOT NULL,                -- ath_…
  user_id    uuid NOT NULL,                -- usr_…, the guardian
  seq        bigint NULL,                  -- people's athletes.facts_seq; null = unversioned
  linked     boolean NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (athlete_id, user_id)
);
CREATE INDEX guardian_link_versions_user_idx ON guardian_link_versions (tenant_id, user_id);

ALTER TABLE guardian_link_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE guardian_link_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY guardian_link_versions_tenant_isolation ON guardian_link_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY guardian_link_versions_migration_bypass ON guardian_link_versions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS pickup_codes_issuer_live_idx ON pickup_codes (tenant_id, issued_by)
  WHERE used_at IS NULL AND cancelled_at IS NULL;
