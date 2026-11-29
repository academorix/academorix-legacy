-- Custom attributes (row 2.52b, blueprint §6 / §10.9): academy-defined fields on a record.
-- The definition lives here; the values live in the record's own `attributes` JSONB (people's
-- enrollments). Tenant-owned: tenant_id, RLS ENABLE + FORCE, a policy on app.tenant_id.
-- Never deleted (archive instead) so stored values keep a definition to render by.

CREATE TABLE structure_custom_attributes (
  tenant_id    uuid NOT NULL,
  id           uuid PRIMARY KEY,               -- public id caf_…
  key          text NOT NULL,                  -- fixed once created
  entity_type  text NOT NULL,                  -- enrollment
  sport_key    text NULL,                      -- null = every sport
  type         text NOT NULL,                  -- text | number | select | boolean | date
  label        jsonb NOT NULL,                 -- {en, ar?, ru?}
  validation   jsonb NOT NULL DEFAULT '{}',    -- {required?, min?, max?, maxLength?, options?}
  version      integer NOT NULL DEFAULT 1,     -- bumped on a breaking change
  archived_at  timestamptz NULL,
  created_at   timestamptz NOT NULL,
  updated_at   timestamptz NOT NULL
);
CREATE INDEX structure_custom_attributes_tenant_idx ON structure_custom_attributes (tenant_id);
CREATE UNIQUE INDEX structure_custom_attributes_key_uq
  ON structure_custom_attributes (tenant_id, entity_type, key);

ALTER TABLE structure_custom_attributes ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_custom_attributes FORCE ROW LEVEL SECURITY;
CREATE POLICY structure_custom_attributes_tenant_isolation ON structure_custom_attributes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY structure_custom_attributes_migration_bypass ON structure_custom_attributes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
