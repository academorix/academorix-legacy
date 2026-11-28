-- Resident academies, "rent not hire" (ACA-1497, ADR 0077, tenancy/resident-academies.ts).
--
-- resident_agreements: one agreement between a host academy and a resident academy is TWO rows,
-- one in each academy, under the same id: each academy's row says its own role, the other
-- academy's id and public name, and the status (invited → active | declined; either side ends).
-- Each row is tenant-owned (RLS ENABLE + FORCE); there is no cross-tenant policy. The server
-- writes the other academy's row under THAT academy's tenant context. `changed_by` is always a
-- user of the row's own academy (never a person of the other academy).
--
-- resident_record_consents: kept in the RESIDENT academy (where the athlete belongs): a guardian's
-- consent that this child's athlete record is shared with one host academy — who, which child,
-- which academy, the wording version and the exact words, when; a withdrawal is recorded on the
-- row (when, by whom) and nothing else ever changes. Deleted with the guardian's account (account
-- erasure) and with the academy (tenant erasure, generic).

CREATE TABLE resident_agreements (
  tenant_id       uuid NOT NULL,
  id              uuid NOT NULL,             -- rag_… the same id on both academies' rows
  role            text NOT NULL CHECK (role IN ('host', 'resident')),
  other_tenant_id uuid NOT NULL,             -- the other academy (registry id; no member data)
  other_name      text NOT NULL,             -- its public name when the row was written
  status          text NOT NULL CHECK (status IN ('invited', 'active', 'declined', 'ended')),
  changed_by      uuid NULL,                 -- usr_… of THIS academy who last moved it (null: the other side did)
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  accepted_at     timestamptz NULL,
  ended_at        timestamptz NULL,
  PRIMARY KEY (tenant_id, id)
);
-- At most one open agreement per pair of academies (per side).
CREATE UNIQUE INDEX resident_agreements_open_pair_key ON resident_agreements (tenant_id, other_tenant_id)
  WHERE status IN ('invited', 'active');

ALTER TABLE resident_agreements ENABLE ROW LEVEL SECURITY;
ALTER TABLE resident_agreements FORCE ROW LEVEL SECURITY;
CREATE POLICY resident_agreements_tenant_isolation ON resident_agreements
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY resident_agreements_migration_bypass ON resident_agreements
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE resident_record_consents (
  tenant_id        uuid NOT NULL,            -- the resident academy (the child's own academy)
  id               uuid NOT NULL DEFAULT gen_random_uuid(),
  agreement_id     uuid NOT NULL,            -- rag_…
  host_tenant_id   uuid NOT NULL,            -- the ONE academy this consent is for
  athlete_id       uuid NOT NULL,            -- ath_… the child (of this academy)
  guardian_user_id uuid NOT NULL,            -- usr_… who agreed
  text_version     text NOT NULL,
  consent_text     text NOT NULL,
  given_at         timestamptz NOT NULL DEFAULT now(),
  withdrawn_at     timestamptz NULL,
  withdrawn_by     uuid NULL,                -- usr_… the guardian who withdrew it
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX resident_record_consents_athlete_idx
  ON resident_record_consents (tenant_id, athlete_id, host_tenant_id, given_at DESC);
CREATE INDEX resident_record_consents_guardian_idx
  ON resident_record_consents (tenant_id, guardian_user_id);

ALTER TABLE resident_record_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE resident_record_consents FORCE ROW LEVEL SECURITY;
CREATE POLICY resident_record_consents_tenant_isolation ON resident_record_consents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY resident_record_consents_migration_bypass ON resident_record_consents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- A consent record is never edited: the only change is its one withdrawal (when, by whom).
CREATE OR REPLACE FUNCTION resident_record_consents_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.withdrawn_at IS NULL
     AND NEW.withdrawn_at IS NOT NULL
     AND NEW.withdrawn_by IS NOT NULL
     AND (to_jsonb(NEW) - 'withdrawn_at' - 'withdrawn_by') = (to_jsonb(OLD) - 'withdrawn_at' - 'withdrawn_by') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'resident_record_consents is append-only (only one withdrawal is recorded)';
END $$;
CREATE TRIGGER resident_record_consents_no_change BEFORE UPDATE ON resident_record_consents
  FOR EACH ROW EXECUTE FUNCTION resident_record_consents_guard();
