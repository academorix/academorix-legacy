-- studio: curricula (row 2.34). The academy's ordered teaching programme for one sport,
-- optionally narrowed to a level and an age group: units (weeks / topics), each an ordered list
-- of drills from the drill library. A unit becomes a session plan with one call. No personal
-- data: titles, focus text and drill ids only.
-- Tenant isolation: RLS ENABLE + FORCE (template: tenantTableSql).

CREATE TABLE curricula (
  id               uuid PRIMARY KEY,                  -- cur_…
  tenant_id        uuid NOT NULL,
  sport_key        text NOT NULL,
  title            text NOT NULL,
  level            text NOT NULL,                     -- '' = every level
  age_group        text NOT NULL,                     -- '' = every age group
  status           text NOT NULL,                     -- draft | published
  content          jsonb NOT NULL,                    -- CurriculumContent (summary, units)
  updated_by       uuid NOT NULL,                     -- usr_…
  updated_by_name  text NOT NULL,
  version          int NOT NULL,
  updated_at       timestamptz NOT NULL,
  archived_at      timestamptz NULL
);
CREATE INDEX curricula_sport_idx ON curricula (tenant_id, sport_key) WHERE archived_at IS NULL;

-- curricula: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS curricula_tenant_idx ON curricula (tenant_id);
ALTER TABLE curricula ENABLE ROW LEVEL SECURITY;
ALTER TABLE curricula FORCE ROW LEVEL SECURITY;
CREATE POLICY curricula_tenant_isolation ON curricula
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY curricula_migration_bypass ON curricula
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
