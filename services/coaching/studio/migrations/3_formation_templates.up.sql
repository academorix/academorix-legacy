-- studio: saved formation templates (X.79). A board's formation is an object inside its content
-- (schema v2: template id + a snapshot of the slots); this table is the library a coach picks
-- from next to the built-in formations. `own` templates belong to their owner, `academy` ones
-- are edited by `studio.academy.edit`. Archived, never deleted. No personal data: names are
-- shapes ("3-5-2 low block"), slots are normalised positions with a role code.
-- Tenant isolation: RLS ENABLE + FORCE (template: tenantTableSql).

CREATE TABLE formation_templates (
  id              uuid PRIMARY KEY,                 -- frm_…
  tenant_id       uuid NOT NULL,
  source          text NOT NULL,                    -- own | academy
  owner_user_id   text NULL,                        -- usr_… for own templates; null for academy
  format          text NOT NULL,                    -- FormatKey: football-11, futsal, basketball …
  name            text NOT NULL,                    -- ≤ 40 characters
  area            text NOT NULL,                    -- full | own_half
  phase           text NOT NULL,                    -- shape | attack | defence | rotation
  slots           jsonb NOT NULL,                   -- [{ id, role, depth 0…1, lateral 0…1 }], 1–15
  version         int NOT NULL,                     -- optimistic lock
  updated_at      timestamptz NOT NULL,
  archived_at     timestamptz NULL
);
-- The picker lists one format's live templates.
CREATE INDEX formation_templates_format_idx ON formation_templates (tenant_id, format) WHERE archived_at IS NULL;

-- formation_templates: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS formation_templates_tenant_idx ON formation_templates (tenant_id);
ALTER TABLE formation_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE formation_templates FORCE ROW LEVEL SECURITY;
CREATE POLICY formation_templates_tenant_isolation ON formation_templates
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY formation_templates_migration_bypass ON formation_templates
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
