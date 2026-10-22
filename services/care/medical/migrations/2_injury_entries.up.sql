-- Injury lifecycle (row 12.5): the recovery timeline under an injury — diagnosis, treatment,
-- scans / photos (file slots in platform/files, never URLs), restrictions and recovery updates.
-- The injury LINKS to safety's incident by `injuries.incident_id`; nothing is merged across
-- databases. Clinical kinds (diagnosis, treatment, media) sit behind a RESTRICTIVE policy that
-- only `withClinical` opens, exactly like clinical_notes; restriction / progress are coach-safe.

CREATE TABLE injury_entries (
  id           uuid PRIMARY KEY,                     -- ine_…
  tenant_id    uuid NOT NULL,
  injury_id    uuid NOT NULL,                        -- inj_…
  kind         text NOT NULL,                        -- diagnosis | treatment | media | restriction | progress
  body         text NOT NULL,                        -- special
  file_id      uuid NULL,                            -- fil_… (media only)
  entered_on   text NOT NULL,
  recorded_by  uuid NOT NULL,
  recorded_at  timestamptz NOT NULL
);
CREATE INDEX injury_entries_injury_idx ON injury_entries (injury_id);
CREATE INDEX IF NOT EXISTS injury_entries_tenant_idx ON injury_entries (tenant_id);
ALTER TABLE injury_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE injury_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY injury_entries_tenant_isolation ON injury_entries
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY injury_entries_migration_bypass ON injury_entries
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE POLICY injury_entries_clinical_only ON injury_entries AS RESTRICTIVE
  USING (kind IN ('restriction', 'progress') OR current_setting('app.medical_clinical', true) = 'on')
  WITH CHECK (kind IN ('restriction', 'progress') OR current_setting('app.medical_clinical', true) = 'on');
