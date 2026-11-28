-- ACA-2584 (CTO ruling, FIG-88): staff never record a consent as if the guardian gave it.
--
-- A paper form on file is its own state in the Consent Centre. Staff upload the scan of the
-- guardian's signed form (a private `consent_paper_form` file) and attest they hold it; the record
-- below keeps who attested, when, the academy's form (a documents template of kind `consent`) and
-- its version, and the file. A Consent Centre row then says "paper" (`basis`), with the staff
-- member as `by_user`, never the guardian. The guardian confirms it (their own row, `basis =
-- 'person'`) or withdraws it. Only photo, medical sharing, emergency treatment and transport may
-- be on paper (PAPER_FORM_KINDS in @academorix/domain); marketing and AI never are.
--
-- Legacy: consents staff recorded in people before the ruling are migrated here honestly, as
-- `paper_legacy` with no form attached (source `legacy_people_link` / `legacy_guest`), never as a
-- guardian's decision. A guardian's own earlier decision comes over as `person`.
--
-- `consents` stays append-only: adding columns with a constant default updates no row, so every
-- existing row reads as `basis = 'person'`. `source_ref` makes the one-off legacy import
-- idempotent (one row per migrated decision); live rows leave it null.
ALTER TABLE consents ADD COLUMN IF NOT EXISTS basis text NOT NULL DEFAULT 'person';
ALTER TABLE consents ADD COLUMN IF NOT EXISTS paper_form_id uuid NULL;
ALTER TABLE consents ADD COLUMN IF NOT EXISTS source_ref text NULL;
ALTER TABLE consents DROP CONSTRAINT IF EXISTS consents_basis_check;
ALTER TABLE consents ADD CONSTRAINT consents_basis_check
  CHECK (basis IN ('person', 'paper', 'paper_legacy')
         AND (basis = 'person') = (paper_form_id IS NULL));
CREATE UNIQUE INDEX IF NOT EXISTS consents_source_ref_uniq
  ON consents (tenant_id, source_ref) WHERE source_ref IS NOT NULL;

CREATE TABLE IF NOT EXISTS consent_paper_forms (
  id                  uuid PRIMARY KEY,                -- cpf_…
  tenant_id           uuid NOT NULL,
  athlete_id          uuid NOT NULL,
  kind                text NOT NULL,                   -- photo | medical_sharing | emergency_treatment | transport
  source              text NOT NULL,                   -- upload | legacy_people_link | legacy_guest
  file_id             uuid NULL,                       -- fil_… (purpose consent_paper_form); null only for legacy
  form_template_id    uuid NULL,                       -- dtp_… (documents template of kind consent)
  form_version        int  NULL,
  attested_by         uuid NOT NULL,                   -- the staff member (legacy: who recorded it)
  attested_by_name    text NOT NULL,
  attested_at         timestamptz NOT NULL,
  attestation_version text NOT NULL,                   -- PAPER_FORM_ATTESTATION_VERSION, or 'legacy'
  created_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (kind IN ('photo', 'medical_sharing', 'emergency_treatment', 'transport')),
  CHECK (source IN ('upload', 'legacy_people_link', 'legacy_guest')),
  CHECK (source <> 'upload'
         OR (file_id IS NOT NULL AND form_template_id IS NOT NULL AND form_version IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS consent_paper_forms_athlete_idx ON consent_paper_forms (athlete_id);
CREATE INDEX IF NOT EXISTS consent_paper_forms_tenant_idx ON consent_paper_forms (tenant_id);
ALTER TABLE consent_paper_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent_paper_forms FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consent_paper_forms_tenant_isolation ON consent_paper_forms;
CREATE POLICY consent_paper_forms_tenant_isolation ON consent_paper_forms
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
DROP POLICY IF EXISTS consent_paper_forms_migration_bypass ON consent_paper_forms;
CREATE POLICY consent_paper_forms_migration_bypass ON consent_paper_forms
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Evidence: append-only like `consents`, except the tenant erasure path (2_erasure.up.sql).
CREATE OR REPLACE FUNCTION consent_paper_forms_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'consent_paper_forms is append-only';
END $$;
DROP TRIGGER IF EXISTS consent_paper_forms_no_change ON consent_paper_forms;
CREATE TRIGGER consent_paper_forms_no_change BEFORE UPDATE OR DELETE ON consent_paper_forms
  FOR EACH ROW EXECUTE FUNCTION consent_paper_forms_append_only();
