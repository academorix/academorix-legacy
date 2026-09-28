-- calendar-sync: per-user Google / Microsoft calendar connections (tokens sealed at rest),
-- busy intervals (times only — never a title), sessions we wrote into a calendar, and the
-- user → staff read model. Tenant isolation: RLS ENABLE + FORCE on app.tenant_id.
-- Global by design (resolved before any tenant is known; no PII): calendar_oauth_states,
-- calendar_channels.

CREATE TABLE calendar_connections (
  id                  uuid PRIMARY KEY,            -- ccl_…
  tenant_id           uuid NOT NULL,
  user_id             uuid NOT NULL,               -- usr_… the staff member (from AuthData)
  provider            text NOT NULL,               -- google | microsoft
  status              text NOT NULL,               -- pending | connected | needs_reconnect | revoked
  push_enabled        boolean NOT NULL,            -- write our sessions into this calendar
  free_busy_enabled   boolean NOT NULL,            -- read busy times for the conflict engine
  token_key_id        text NULL,                   -- CalendarTokenEncryptionKey keyring id (rotation)
  token_blob          text NULL,                   -- AES-256-GCM({access, refresh, expiresAt}); NULL = purged
  token_expires_at    timestamptz NULL,
  sync_token          text NULL,                   -- Google nextSyncToken / Graph deltaLink
  channel_id          text NULL,                   -- Google channel id / Graph subscription id
  channel_resource_id text NULL,                   -- Google resourceId (stop)
  channel_expires_at  timestamptz NULL,
  last_sync_at        timestamptz NULL,
  status_reason       text NULL,
  created_at          timestamptz NOT NULL,
  updated_at          timestamptz NOT NULL
);
CREATE UNIQUE INDEX calendar_connections_user_provider_key ON calendar_connections (tenant_id, user_id, provider);

CREATE TABLE busy_items (
  connection_id  uuid NOT NULL,
  item_key       text NOT NULL,                    -- SHA-256 of the provider's event id
  tenant_id      uuid NOT NULL,
  starts_at      timestamptz NOT NULL,
  ends_at        timestamptz NOT NULL,
  PRIMARY KEY (connection_id, item_key)
);

CREATE TABLE pushed_events (
  connection_id  uuid NOT NULL,
  event_id       uuid NOT NULL,                    -- evt_… our session
  tenant_id      uuid NOT NULL,
  external_id    text NOT NULL,                    -- the provider's event id
  updated_at     timestamptz NOT NULL,
  PRIMARY KEY (connection_id, event_id)
);

CREATE TABLE staff_links (
  user_id     uuid NOT NULL,
  staff_id    uuid NOT NULL,
  tenant_id   uuid NOT NULL,
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (user_id, staff_id)
);
CREATE INDEX staff_links_staff_idx ON staff_links (staff_id);

-- Global by design ------------------------------------------------------------------------------

CREATE TABLE calendar_oauth_states (
  state_hash       text PRIMARY KEY,               -- SHA-256 of `state`
  provider         text NOT NULL,
  tenant_id        uuid NOT NULL,
  connection_id    uuid NOT NULL,
  user_id          uuid NOT NULL,
  verifier_key_id  text NOT NULL,
  verifier_blob    text NOT NULL,                  -- AES-256-GCM(PKCE verifier)
  expires_at       timestamptz NOT NULL,
  completed_at     timestamptz NULL,
  outcome          text NULL,
  created_at       timestamptz NOT NULL
);

-- Push notification routing: channel / subscription → tenant + connection.
CREATE TABLE calendar_channels (
  channel_id     text PRIMARY KEY,
  provider       text NOT NULL,
  tenant_id      uuid NOT NULL,
  connection_id  uuid NOT NULL,
  token_hash     text NOT NULL,                    -- SHA-256 of the channel token / clientState
  expires_at     timestamptz NOT NULL
);
CREATE INDEX calendar_channels_expiry_idx ON calendar_channels (expires_at);

-- calendar_connections: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS calendar_connections_tenant_idx ON calendar_connections (tenant_id);
ALTER TABLE calendar_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_connections FORCE ROW LEVEL SECURITY;
CREATE POLICY calendar_connections_tenant_isolation ON calendar_connections
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY calendar_connections_migration_bypass ON calendar_connections
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- busy_items: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS busy_items_tenant_idx ON busy_items (tenant_id);
ALTER TABLE busy_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE busy_items FORCE ROW LEVEL SECURITY;
CREATE POLICY busy_items_tenant_isolation ON busy_items
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY busy_items_migration_bypass ON busy_items
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- pushed_events: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS pushed_events_tenant_idx ON pushed_events (tenant_id);
ALTER TABLE pushed_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE pushed_events FORCE ROW LEVEL SECURITY;
CREATE POLICY pushed_events_tenant_isolation ON pushed_events
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pushed_events_migration_bypass ON pushed_events
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- staff_links: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS staff_links_tenant_idx ON staff_links (tenant_id);
ALTER TABLE staff_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_links FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_links_tenant_isolation ON staff_links
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY staff_links_migration_bypass ON staff_links
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
