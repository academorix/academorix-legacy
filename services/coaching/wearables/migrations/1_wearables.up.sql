-- wearables (Footbar): placements read model, data consents, connections (tokens encrypted at
-- rest), imported sessions (SI metrics), EPTS requests (aggregates only, never the raw stream).
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db tenantTableSql).
-- Global by design (no tenant yet when they are read, no PII): oauth_states, footbar_users,
-- webhook_deliveries, request_budget.

CREATE EXTENSION IF NOT EXISTS ltree;

CREATE TABLE athlete_placements (
  athlete_id  uuid NOT NULL,
  team_id     uuid NOT NULL,
  tenant_id   uuid NOT NULL,
  scope_id    uuid NOT NULL,                       -- = team_id (a team IS a scope node)
  scope_path  ltree NOT NULL,                      -- the team's node; rewritten on scope-changed (moved)
  sport_key   text NOT NULL,
  active      boolean NOT NULL,
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (athlete_id, team_id)
);

CREATE TABLE data_consents (
  id          uuid PRIMARY KEY,                    -- dcs_… "Share Footbar data with <academy>"
  tenant_id   uuid NOT NULL,
  athlete_id  uuid NOT NULL,
  provider    text NOT NULL,
  granted_by  uuid NOT NULL,                       -- usr_… guardian / adult athlete / staff
  granted_at  timestamptz NOT NULL,
  revoked_at  timestamptz NULL
);

CREATE TABLE connections (
  id                uuid PRIMARY KEY,              -- xcn_…
  tenant_id         uuid NOT NULL,
  athlete_id        uuid NOT NULL,
  provider          text NOT NULL,                 -- footbar
  status            text NOT NULL,                 -- pending | connected | needs_reconnect | revoked
  scope             text NOT NULL,                 -- read_from_trackers | read
  external_user_id  text NULL,                     -- Footbar user.id (not PII on its own)
  connected_by      uuid NOT NULL,                 -- usr_…
  consent_id        uuid NOT NULL,                 -- dcs_…
  connected_at      timestamptz NULL,
  last_sync_at      timestamptz NULL,
  status_reason     text NULL,
  token_key_id      text NULL,                     -- keyring id of FootbarTokenEncryptionKey (rotation)
  token_blob        text NULL,                     -- AES-256-GCM(StoredTokens), AAD = connection id; NULL = purged
  token_expires_at  timestamptz NULL,
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL
);
CREATE UNIQUE INDEX connections_athlete_provider_key ON connections (tenant_id, athlete_id, provider);

CREATE TABLE wearable_sessions (
  id                uuid PRIMARY KEY,              -- wrs_…
  tenant_id         uuid NOT NULL,
  connection_id     uuid NOT NULL,
  athlete_id        uuid NOT NULL,
  provider          text NOT NULL,
  external_id       text NOT NULL,                 -- Footbar session id
  title             text NOT NULL,
  activity          text NOT NULL,                 -- match | small_sided | training | running
  position          text NULL,
  starts_at         timestamptz NOT NULL,
  ends_at           timestamptz NOT NULL,
  metrics           jsonb NOT NULL,                -- WearableMetrics (SI units)
  match             jsonb NOT NULL,                -- SessionMatch
  match_event_id    uuid NULL,                     -- evt_… when matched (event load)
  match_team_id     uuid NULL,                     -- tea_… when matched (team load)
  imported_at       timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL
);
CREATE UNIQUE INDEX wearable_sessions_external_key ON wearable_sessions (tenant_id, connection_id, external_id);
CREATE INDEX wearable_sessions_athlete_idx ON wearable_sessions (athlete_id, starts_at);
CREATE INDEX wearable_sessions_event_idx ON wearable_sessions (match_event_id);

CREATE TABLE epts_requests (
  id                   uuid PRIMARY KEY,           -- ept_…
  tenant_id            uuid NOT NULL,
  wearable_session_id  uuid NOT NULL,
  requested_by         uuid NOT NULL,              -- usr_…
  requested_by_name    text NOT NULL,
  status               text NOT NULL,              -- quoted | queued | preparing | ready | failed
  token_hash           text NOT NULL,              -- SHA-256 of the confirmation token (never the token)
  quote_expires_at     timestamptz NOT NULL,
  price_minor          int NOT NULL,
  currency             text NOT NULL,
  tier                 text NOT NULL,
  retry_after_s        int NULL,
  next_attempt_at      timestamptz NULL,
  attempts             int NOT NULL,
  summary              jsonb NULL,                 -- aggregates only
  error                text NULL,
  cost_recorded_at     timestamptz NULL,
  created_at           timestamptz NOT NULL,
  updated_at           timestamptz NOT NULL
);
CREATE INDEX epts_requests_session_idx ON epts_requests (wearable_session_id);

-- Global by design ------------------------------------------------------------------------------

-- Pending OAuth attempts: the callback has no session, so it resolves the tenant from here.
CREATE TABLE oauth_states (
  state_hash     text PRIMARY KEY,                 -- SHA-256 of `state` (the value is never stored)
  tenant_id      uuid NOT NULL,
  connection_id  uuid NOT NULL,
  athlete_id     uuid NOT NULL,
  user_id        uuid NOT NULL,
  verifier_key_id text NOT NULL,
  verifier_blob  text NOT NULL,                    -- AES-256-GCM(PKCE verifier)
  expires_at     timestamptz NOT NULL,             -- 10 minutes
  completed_at   timestamptz NULL,
  outcome        text NULL,                        -- connected | failed
  created_at     timestamptz NOT NULL
);

-- Footbar user id → the connections that hold it (webhooks name only the user).
CREATE TABLE footbar_users (
  external_user_id  text NOT NULL,
  connection_id     uuid NOT NULL,
  tenant_id         uuid NOT NULL,
  PRIMARY KEY (external_user_id, connection_id)
);

-- Webhook idempotency: (object_id, aspect_type, event_time).
CREATE TABLE webhook_deliveries (
  idempotency_key  text PRIMARY KEY,
  received_at      timestamptz NOT NULL,
  processed_at     timestamptz NULL,
  outcome          text NULL
);

-- The app's weekly Footbar request meter (counted per app, across academies).
CREATE TABLE request_budget (
  week_start  date PRIMARY KEY,
  used        int NOT NULL,
  alerted_at  timestamptz NULL
);

-- athlete_placements: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS athlete_placements_tenant_idx ON athlete_placements (tenant_id);
CREATE INDEX IF NOT EXISTS athlete_placements_scope_path_gist ON athlete_placements USING GIST (scope_path);
ALTER TABLE athlete_placements ENABLE ROW LEVEL SECURITY;
ALTER TABLE athlete_placements FORCE ROW LEVEL SECURITY;
CREATE POLICY athlete_placements_tenant_isolation ON athlete_placements
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY athlete_placements_migration_bypass ON athlete_placements
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- data_consents: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS data_consents_tenant_idx ON data_consents (tenant_id);
ALTER TABLE data_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_consents FORCE ROW LEVEL SECURITY;
CREATE POLICY data_consents_tenant_isolation ON data_consents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY data_consents_migration_bypass ON data_consents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- connections: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS connections_tenant_idx ON connections (tenant_id);
ALTER TABLE connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE connections FORCE ROW LEVEL SECURITY;
CREATE POLICY connections_tenant_isolation ON connections
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY connections_migration_bypass ON connections
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- wearable_sessions: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS wearable_sessions_tenant_idx ON wearable_sessions (tenant_id);
ALTER TABLE wearable_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE wearable_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY wearable_sessions_tenant_isolation ON wearable_sessions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY wearable_sessions_migration_bypass ON wearable_sessions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- epts_requests: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS epts_requests_tenant_idx ON epts_requests (tenant_id);
ALTER TABLE epts_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE epts_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY epts_requests_tenant_isolation ON epts_requests
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY epts_requests_migration_bypass ON epts_requests
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
