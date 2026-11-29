-- Reusing one's own official photo in another academy (ACA-1473, tenancy/staff-photo-reuse.ts).
-- One row per "Use this photo" the person agreed to, kept in the academy the copy went TO: who,
-- their staff record here, the consent sentence's version and the exact words they agreed to
-- (they name both academies), and when. No file id and no id of the other academy: nothing links
-- the two copies. Deleted with the person's account (account erasure) and with the academy
-- (tenant erasure, generic).

CREATE TABLE staff_photo_reuse_consents (
  tenant_id    uuid NOT NULL,
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  staff_id     uuid NOT NULL,          -- stf_… the person's staff record in this academy
  user_id      uuid NOT NULL,          -- usr_… the person (only they can start a reuse)
  text_version text NOT NULL,
  consent_text text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX staff_photo_reuse_consents_user_idx ON staff_photo_reuse_consents (tenant_id, user_id);

ALTER TABLE staff_photo_reuse_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_photo_reuse_consents FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_photo_reuse_consents_tenant_isolation ON staff_photo_reuse_consents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY staff_photo_reuse_consents_migration_bypass ON staff_photo_reuse_consents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
