-- scheduling: teams / rosters / person links (read models), resources, the season calendar,
-- ratio rules (read model), series + sessions, RSVPs, ICS feeds, free/busy, facility occupancy.
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db tenantTableSql).
-- `feed_tokens` is global by design (resolves a public feed URL to its tenant; no PII).

CREATE EXTENSION IF NOT EXISTS ltree;

CREATE TABLE teams (
  id               uuid PRIMARY KEY,               -- tea_…; the same UUID as the team's scope node
  tenant_id        uuid NOT NULL,
  scope_id         uuid NOT NULL,                  -- = id (a team IS a node)
  scope_path       ltree NOT NULL,                 -- rewritten on scope-changed (moved)
  name             text NOT NULL,
  sport_key        text NOT NULL,
  age_group        text NULL,                      -- "U10" (ratio rules when ages are unknown)
  branch_scope_id  uuid NULL,
  branch_name      text NOT NULL,
  coach_staff_ids  text[] NOT NULL DEFAULT '{}',   -- public staff ids, head coach first
  status           text NOT NULL,                  -- active | archived
  updated_at       timestamptz NOT NULL
);

CREATE TABLE roster_members (
  team_id        uuid NOT NULL,
  athlete_id     uuid NOT NULL,
  tenant_id      uuid NOT NULL,
  first_name     text NOT NULL,                    -- PII (squads, first-name-only feeds)
  last_name      text NOT NULL,                    -- PII (squads; never in feeds)
  date_of_birth  text NULL,                        -- YYYY-MM-DD; ratio rules (youngest applies)
  updated_at     timestamptz NOT NULL,
  PRIMARY KEY (team_id, athlete_id)
);
CREATE INDEX roster_members_athlete_idx ON roster_members (athlete_id);

CREATE TABLE person_links (
  user_id     uuid NOT NULL,
  relation    text NOT NULL,                       -- guardian | self | staff
  target_id   text NOT NULL,                       -- ath_… (guardian, self) or stf_… (staff)
  tenant_id   uuid NOT NULL,
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (user_id, relation, target_id)
);

CREATE TABLE resources (
  id          uuid PRIMARY KEY,                    -- res_…
  tenant_id   uuid NOT NULL,
  scope_id    uuid NOT NULL,                       -- the branch node
  scope_path  ltree NOT NULL,
  kind        text NOT NULL,                       -- venue | hall | court | pitch | pool | lane | coach
  name        text NOT NULL,
  parent_id   uuid NULL,                           -- booking a parent books its children
  capacity    int NULL,
  shared      boolean NOT NULL,
  staff_id    uuid NULL,                           -- coach lanes
  sport_keys  text[] NOT NULL DEFAULT '{}',
  sort_order  int NOT NULL,
  location    jsonb NULL,
  archived_at timestamptz NULL,
  version     int NOT NULL,
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL
);
CREATE INDEX resources_parent_idx ON resources (parent_id);

CREATE TABLE calendar_settings (
  tenant_id   uuid PRIMARY KEY,
  time_zone   text NOT NULL,                       -- IANA zone every wall time is expanded in
  season      jsonb NULL,                          -- { seasonId, name, startsOn, endsOn }
  breaks      jsonb NOT NULL DEFAULT '[]',         -- CalendarBreak[]
  version     int NOT NULL,
  updated_at  timestamptz NOT NULL
);

CREATE TABLE ratio_rules (
  tenant_id   uuid PRIMARY KEY,
  rules       jsonb NOT NULL,                      -- safety's RatioRule[]
  updated_at  timestamptz NOT NULL
);

CREATE TABLE series (
  id                uuid PRIMARY KEY,              -- ser_…
  tenant_id         uuid NOT NULL,
  scope_id          uuid NOT NULL,                 -- the team node
  scope_path        ltree NOT NULL,
  team_id           uuid NOT NULL,
  kind              text NOT NULL,
  title             text NOT NULL,
  time_zone         text NOT NULL,
  start_local       text NOT NULL,                 -- DTSTART in wall time (YYYY-MM-DDTHH:mm)
  duration_minutes  int NOT NULL,
  rrule             text NOT NULL,                 -- RRULE body; UNTIL is wall time
  resource_ids      text[] NOT NULL DEFAULT '{}',
  coach_staff_ids   text[] NOT NULL DEFAULT '{}',
  skip_breaks       boolean NOT NULL,
  exceptions        jsonb NOT NULL DEFAULT '{}',   -- key (original local start) → moved / cancelled
  rsvp              jsonb NOT NULL,                -- RsvpSettings
  version           int NOT NULL,
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL
);

CREATE TABLE events (
  id               uuid PRIMARY KEY,               -- evt_…
  tenant_id        uuid NOT NULL,
  scope_id         uuid NOT NULL,                  -- the team node
  scope_path       ltree NOT NULL,
  team_id          uuid NOT NULL,
  branch_scope_id  uuid NULL,
  sport_key        text NOT NULL,
  kind             text NOT NULL,                  -- training | match | trial | private_session
  status           text NOT NULL,                  -- scheduled | cancelled | completed
  title            text NOT NULL,
  starts_at        timestamptz NOT NULL,
  ends_at          timestamptz NOT NULL,
  meet_at          timestamptz NULL,
  venue            text NOT NULL,
  notes            text NULL,
  cancel_reason    text NULL,
  series_id        uuid NULL,
  occurrence_key   text NULL,                      -- RECURRENCE-ID (original local start)
  resource_ids     text[] NOT NULL DEFAULT '{}',
  coach_staff_ids  text[] NOT NULL DEFAULT '{}',
  version          int NOT NULL,                   -- ICS SEQUENCE + optimistic lock
  last_chased_at   timestamptz NULL,
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL
);
CREATE INDEX events_time_idx ON events (tenant_id, starts_at);
CREATE INDEX events_team_idx ON events (team_id, starts_at);
CREATE UNIQUE INDEX events_occurrence_uniq ON events (series_id, occurrence_key) WHERE series_id IS NOT NULL;

CREATE TABLE rsvps (
  event_id      uuid NOT NULL,
  athlete_id    uuid NOT NULL,
  tenant_id     uuid NOT NULL,
  scope_id      uuid NOT NULL,
  scope_path    ltree NOT NULL,
  status        text NOT NULL,                     -- pending | confirmed | declined | cancelled
  note          text NULL,
  responded_by  uuid NULL,
  responded_at  timestamptz NULL,
  version       int NOT NULL,
  PRIMARY KEY (event_id, athlete_id)
);
CREATE INDEX rsvps_athlete_idx ON rsvps (athlete_id);

CREATE TABLE calendar_feeds (
  id               uuid PRIMARY KEY,               -- cal_…
  tenant_id        uuid NOT NULL,
  owner_kind       text NOT NULL,                  -- family | athlete | coach | team
  owner_id         text NOT NULL,                  -- usr_ / ath_ / stf_ / tea_
  label            text NOT NULL,                  -- first name only ("Adam's sessions")
  created_by       uuid NOT NULL,
  token_hint       text NOT NULL,                  -- the token's last 4 characters
  created_at       timestamptz NOT NULL,
  revoked_at       timestamptz NULL,
  last_fetched_at  timestamptz NULL
);

CREATE TABLE feed_tokens (
  feed_id     uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  token_hash  text NOT NULL,                       -- SHA-256 (hex); the token itself is never stored
  revoked_at  timestamptz NULL
);

CREATE TABLE busy_blocks (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  staff_id    uuid NOT NULL,
  provider    text NOT NULL,                       -- google | microsoft
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL
);
CREATE INDEX busy_blocks_staff_idx ON busy_blocks (staff_id, starts_at);

CREATE TABLE facility_slots (
  id           text PRIMARY KEY,                   -- fbk_… / fbl_…
  tenant_id    uuid NOT NULL,
  kind         text NOT NULL,                      -- booking | block
  resource_id  uuid NOT NULL,
  title        text NOT NULL,
  starts_at    timestamptz NOT NULL,
  ends_at      timestamptz NOT NULL,
  headcount    int NOT NULL,
  live         boolean NOT NULL,
  updated_at   timestamptz NOT NULL
);

-- teams: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS teams_tenant_idx ON teams (tenant_id);
CREATE INDEX IF NOT EXISTS teams_scope_path_gist ON teams USING GIST (scope_path);
ALTER TABLE teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE teams FORCE ROW LEVEL SECURITY;
CREATE POLICY teams_tenant_isolation ON teams
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY teams_migration_bypass ON teams
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- roster_members: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS roster_members_tenant_idx ON roster_members (tenant_id);
ALTER TABLE roster_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE roster_members FORCE ROW LEVEL SECURITY;
CREATE POLICY roster_members_tenant_isolation ON roster_members
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY roster_members_migration_bypass ON roster_members
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- person_links: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS person_links_tenant_idx ON person_links (tenant_id);
ALTER TABLE person_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE person_links FORCE ROW LEVEL SECURITY;
CREATE POLICY person_links_tenant_isolation ON person_links
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY person_links_migration_bypass ON person_links
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- resources: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS resources_tenant_idx ON resources (tenant_id);
CREATE INDEX IF NOT EXISTS resources_scope_path_gist ON resources USING GIST (scope_path);
ALTER TABLE resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE resources FORCE ROW LEVEL SECURITY;
CREATE POLICY resources_tenant_isolation ON resources
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY resources_migration_bypass ON resources
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- calendar_settings: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS calendar_settings_tenant_idx ON calendar_settings (tenant_id);
ALTER TABLE calendar_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY calendar_settings_tenant_isolation ON calendar_settings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY calendar_settings_migration_bypass ON calendar_settings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ratio_rules: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS ratio_rules_tenant_idx ON ratio_rules (tenant_id);
ALTER TABLE ratio_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE ratio_rules FORCE ROW LEVEL SECURITY;
CREATE POLICY ratio_rules_tenant_isolation ON ratio_rules
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ratio_rules_migration_bypass ON ratio_rules
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- series: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS series_tenant_idx ON series (tenant_id);
CREATE INDEX IF NOT EXISTS series_scope_path_gist ON series USING GIST (scope_path);
ALTER TABLE series ENABLE ROW LEVEL SECURITY;
ALTER TABLE series FORCE ROW LEVEL SECURITY;
CREATE POLICY series_tenant_isolation ON series
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY series_migration_bypass ON series
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- events: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS events_tenant_idx ON events (tenant_id);
CREATE INDEX IF NOT EXISTS events_scope_path_gist ON events USING GIST (scope_path);
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE events FORCE ROW LEVEL SECURITY;
CREATE POLICY events_tenant_isolation ON events
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY events_migration_bypass ON events
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- rsvps: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS rsvps_tenant_idx ON rsvps (tenant_id);
CREATE INDEX IF NOT EXISTS rsvps_scope_path_gist ON rsvps USING GIST (scope_path);
ALTER TABLE rsvps ENABLE ROW LEVEL SECURITY;
ALTER TABLE rsvps FORCE ROW LEVEL SECURITY;
CREATE POLICY rsvps_tenant_isolation ON rsvps
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY rsvps_migration_bypass ON rsvps
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- calendar_feeds: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS calendar_feeds_tenant_idx ON calendar_feeds (tenant_id);
ALTER TABLE calendar_feeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_feeds FORCE ROW LEVEL SECURITY;
CREATE POLICY calendar_feeds_tenant_isolation ON calendar_feeds
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY calendar_feeds_migration_bypass ON calendar_feeds
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- busy_blocks: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS busy_blocks_tenant_idx ON busy_blocks (tenant_id);
ALTER TABLE busy_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE busy_blocks FORCE ROW LEVEL SECURITY;
CREATE POLICY busy_blocks_tenant_isolation ON busy_blocks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY busy_blocks_migration_bypass ON busy_blocks
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- facility_slots: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS facility_slots_tenant_idx ON facility_slots (tenant_id);
ALTER TABLE facility_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE facility_slots FORCE ROW LEVEL SECURITY;
CREATE POLICY facility_slots_tenant_isolation ON facility_slots
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY facility_slots_migration_bypass ON facility_slots
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

