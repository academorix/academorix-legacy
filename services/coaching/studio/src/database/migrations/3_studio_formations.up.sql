-- studio: academy formations (row 2.67). A tenant's own shapes beside the built-in library in
-- @academorix/domain. Every edit bumps `version` and keeps the previous shape in `history`, so a
-- lineup pinned to v1 still renders after the formation moves to v2. Nothing is deleted.
-- Tenant isolation: RLS ENABLE + FORCE (template: tenantTableSql).

CREATE TABLE studio_formations (
  id             uuid PRIMARY KEY,                  -- fmn_…
  tenant_id      uuid NOT NULL,
  sport_key      text NOT NULL,
  format         text NOT NULL,                     -- FormatKey ("football-11", "basketball", …)
  name           text NOT NULL,
  area           text NOT NULL,                     -- full | own_half
  phase          text NOT NULL,                     -- shape | attack | defence | rotation
  slots          jsonb NOT NULL,                    -- FormationSlot[] (stable slot ids)
  history        jsonb NOT NULL,                    -- earlier versions: [{ version, name, area, slots }]
  owner_user_id  uuid NOT NULL,
  version        int NOT NULL,
  updated_at     timestamptz NOT NULL
);

-- studio_formations: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS studio_formations_tenant_idx ON studio_formations (tenant_id, sport_key);
ALTER TABLE studio_formations ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_formations FORCE ROW LEVEL SECURITY;
CREATE POLICY studio_formations_tenant_isolation ON studio_formations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY studio_formations_migration_bypass ON studio_formations
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
