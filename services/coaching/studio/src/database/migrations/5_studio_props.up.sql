-- studio: prop assets (row 12.25). A kit, ball, cones or trophy made by an image→3D provider from a
-- reference image of the object (never a person). The image and the model are file slots in
-- platform/files (private bucket, signed URLs); this row keeps their ids and the provider's ref.
-- A prop is archived, never deleted: a board that placed it keeps its own copy of the name.
-- Tenant isolation: RLS ENABLE + FORCE (template: tenantTableSql).

CREATE TABLE studio_props (
  id             uuid PRIMARY KEY,                  -- prp_…
  tenant_id      uuid NOT NULL,
  kind           text NOT NULL,                     -- kit | ball | cones | trophy
  name           text NOT NULL,
  provider       text NOT NULL,                     -- the provider's key ("fake" until one is chosen)
  provider_ref   text NOT NULL,                     -- the provider's own id for the asset
  image_file_id  uuid NOT NULL,                     -- fil_… (purpose studio_prop_image)
  model_file_id  uuid NOT NULL,                     -- fil_… (purpose studio_prop_model, GLB)
  created_by     uuid NOT NULL,                     -- usr_…
  created_at     timestamptz NOT NULL,
  archived_at    timestamptz
);

-- studio_props: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS studio_props_tenant_idx ON studio_props (tenant_id, name);
ALTER TABLE studio_props ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_props FORCE ROW LEVEL SECURITY;
CREATE POLICY studio_props_tenant_isolation ON studio_props
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY studio_props_migration_bypass ON studio_props
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
