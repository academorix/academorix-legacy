-- studio: shot & event maps (row 12.24). One row per tagged event (two-tap tagging on the
-- board / coach screen). Performance data of a minor: the athlete's coaches, family and console
-- staff only — never marketing. Nothing is deleted: undo voids (`voided_at`).
-- Tenant isolation: RLS ENABLE + FORCE (template: tenantTableSql).

CREATE TABLE map_events (
  id            uuid PRIMARY KEY,                   -- mev_…
  tenant_id     uuid NOT NULL,
  team_id       text NOT NULL,
  scope_path    text NOT NULL,                      -- the team node's path (grant check)
  sport_key     text NOT NULL,
  session_id    text NOT NULL,                      -- evt_… (training) or fxt_… (fixture)
  athlete_id    uuid NOT NULL,                      -- ath_…
  kind          text NOT NULL,                      -- sport(key).studio.eventMap.kinds
  from_point    jsonb NOT NULL,                     -- {x, y} court-normalised 0..1
  target        text NULL,
  result        text NOT NULL,                      -- success | fail
  t_ms          int NOT NULL,                       -- ms from the session start
  period        int NULL,
  tagged_by     uuid NOT NULL,                      -- usr_…
  created_at    timestamptz NOT NULL,
  voided_at     timestamptz NULL
);
CREATE INDEX map_events_athlete_idx ON map_events (tenant_id, athlete_id);
CREATE INDEX map_events_team_idx ON map_events (tenant_id, team_id, session_id);

-- map_events: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS map_events_tenant_idx ON map_events (tenant_id);
ALTER TABLE map_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE map_events FORCE ROW LEVEL SECURITY;
CREATE POLICY map_events_tenant_isolation ON map_events
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY map_events_migration_bypass ON map_events
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
