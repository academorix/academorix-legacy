-- development: stylised player avatars (row 12.25). One row per athlete: the GLB model and PNG
-- render as private platform/files slots (owner = the athlete) plus the provider's ref. A photo
-- consent withdrawal deletes the row, both files and the provider copy (`api-avatars.ts`).
CREATE TABLE card_avatars (
  athlete_id      uuid PRIMARY KEY,                -- ath_…
  tenant_id       uuid NOT NULL,
  provider        text NOT NULL,
  provider_ref    text NOT NULL,
  model_file_id   uuid NOT NULL,                   -- fil_… (avatar_model)
  render_file_id  uuid NOT NULL,                   -- fil_… (avatar_render)
  created_by      uuid NOT NULL,
  created_at      timestamptz NOT NULL
);

-- card_avatars: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS card_avatars_tenant_idx ON card_avatars (tenant_id);
ALTER TABLE card_avatars ENABLE ROW LEVEL SECURITY;
ALTER TABLE card_avatars FORCE ROW LEVEL SECURITY;
CREATE POLICY card_avatars_tenant_isolation ON card_avatars
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY card_avatars_migration_bypass ON card_avatars
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
