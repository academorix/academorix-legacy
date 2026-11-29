-- verification KYB (backlog 17.4): the people linked to a business (organization) case.
-- A business case is a verification_cases row with subject_kind = 'organization' and no subject
-- user (the academy itself). Each required person verifies through their own individual case
-- (linked_case_id); the business case is verified only when the entity and every required person
-- are (domain.ts aggregateKyb). No name, DOB, ownership share or document is stored here.
--
-- Tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass clause):
--   verification_parties

CREATE TABLE verification_parties (
  id              uuid PRIMARY KEY,                 -- vpt_…
  tenant_id       uuid NOT NULL,
  case_id         uuid NOT NULL REFERENCES verification_cases (id),  -- the business case
  role            text NOT NULL,
  subject_user_id uuid NOT NULL,                    -- a member of the academy (usr_…)
  required        boolean NOT NULL,                 -- the KYB policy needs this person's own KYC
  linked_case_id  uuid NULL REFERENCES verification_cases (id),      -- their individual case
  source          text NOT NULL,                    -- declared (registry / document: later slices)
  created_by      uuid NOT NULL,
  created_at      timestamptz NOT NULL,
  CONSTRAINT verification_parties_role_chk CHECK (role IN (
    'director','officer','shareholder','ubo','authorized_representative')),
  CONSTRAINT verification_parties_source_chk CHECK (source IN ('registry','document','declared')),
  UNIQUE (case_id, subject_user_id, role)
);
CREATE INDEX IF NOT EXISTS verification_parties_linked_idx ON verification_parties (tenant_id, linked_case_id);

ALTER TABLE verification_parties ENABLE ROW LEVEL SECURITY;
ALTER TABLE verification_parties FORCE ROW LEVEL SECURITY;
CREATE POLICY verification_parties_tenant_isolation ON verification_parties
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY verification_parties_migration_bypass ON verification_parties
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
