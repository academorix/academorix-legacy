-- 2.34: ladders — a standing order of players, challenges between them and the results that
-- move the order. Tenant-level records like competitions; athlete names come from comp_athletes.
-- Tenant isolation: RLS ENABLE + FORCE on every table (template: @academorix/db tenantTableSql).

CREATE TABLE ladders (
  id          uuid PRIMARY KEY,                    -- ldr_…
  tenant_id   uuid NOT NULL,
  name        text NOT NULL,
  sport_key   text NOT NULL,
  status      text NOT NULL,                       -- active | archived
  rules       jsonb NOT NULL,                      -- LadderRules (challenge window)
  created_by  uuid NOT NULL,
  created_at  timestamptz NOT NULL,
  version     int NOT NULL
);
CREATE INDEX ladders_tenant_idx ON ladders (tenant_id);
ALTER TABLE ladders ENABLE ROW LEVEL SECURITY;
ALTER TABLE ladders FORCE ROW LEVEL SECURITY;
CREATE POLICY ladders_tenant_isolation ON ladders
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ladders_migration_bypass ON ladders
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE ladder_players (
  id          uuid PRIMARY KEY,                    -- ldp_…
  tenant_id   uuid NOT NULL,
  ladder_id   uuid NOT NULL,
  athlete_id  uuid NOT NULL,
  position    int NOT NULL,                        -- 1 = top; 0 once the player has left
  active      boolean NOT NULL,
  joined_at   timestamptz NOT NULL,
  left_at     timestamptz NULL
);
CREATE UNIQUE INDEX ladder_players_once_idx ON ladder_players (ladder_id, athlete_id);
CREATE INDEX ladder_players_tenant_idx ON ladder_players (tenant_id);
CREATE INDEX ladder_players_ladder_idx ON ladder_players (ladder_id, position) WHERE active;
CREATE INDEX ladder_players_athlete_idx ON ladder_players (athlete_id) WHERE active;
ALTER TABLE ladder_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE ladder_players FORCE ROW LEVEL SECURITY;
CREATE POLICY ladder_players_tenant_isolation ON ladder_players
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ladder_players_migration_bypass ON ladder_players
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE ladder_challenges (
  id                   uuid PRIMARY KEY,           -- ldc_…
  tenant_id            uuid NOT NULL,
  ladder_id            uuid NOT NULL,
  challenger_id        uuid NOT NULL,              -- ladder_players.id
  defender_id          uuid NOT NULL,              -- ladder_players.id
  challenger_position  int NOT NULL,               -- places when the challenge was made
  defender_position    int NOT NULL,
  status               text NOT NULL,              -- open | played | forfeited | withdrawn
  play_by              timestamptz NOT NULL,
  result               jsonb NULL,                 -- FixtureResult; challenger = home
  winner               text NULL,                  -- challenger | defender
  created_by           uuid NOT NULL,
  created_at           timestamptz NOT NULL,
  decided_by           uuid NULL,
  decided_at           timestamptz NULL,
  version              int NOT NULL
);
CREATE INDEX ladder_challenges_tenant_idx ON ladder_challenges (tenant_id);
CREATE INDEX ladder_challenges_ladder_idx ON ladder_challenges (ladder_id, status);
ALTER TABLE ladder_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE ladder_challenges FORCE ROW LEVEL SECURITY;
CREATE POLICY ladder_challenges_tenant_isolation ON ladder_challenges
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ladder_challenges_migration_bypass ON ladder_challenges
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
