-- config (spec 042 remote-config): release policy, platform status and feature-flag overrides
-- over the coded catalogue (`@academorix/api` FLAG_CATALOGUE). No data is inserted here: an
-- absent row means the built-in default (operational; minimum version 0.0.0), so no environment
-- — production included — carries seeded configuration.
--
-- Transitional storage: spec 049 settings-framework moves these rows into its own tables
-- (`platform_values` for release / status / global flags, `scope_values` for tenant and user
-- flags) as its first "move", then drops these tables. Keep the shape simple for that backfill:
-- one row per (subject, key) with a jsonb value.

-- Global by design: one policy per platform, written by Platform Operators only (code-enforced).
CREATE TABLE release_policies (
  platform            text PRIMARY KEY CHECK (platform IN ('ios', 'android', 'web')),
  minimum_version     text NOT NULL,                 -- below → dismissible notice
  force_update_below  text NOT NULL,                 -- below → update before use
  update_url          text NULL,
  updated_by          uuid NOT NULL,                 -- operator user (usr_…)
  updated_at          timestamptz NOT NULL
);

-- Global by design: a single row (id = 1).
CREATE TABLE platform_status (
  id          int PRIMARY KEY CHECK (id = 1),
  state       text NOT NULL CHECK (state IN ('operational', 'maintenance')),
  message     text NULL,
  until       timestamptz NULL,
  updated_by  uuid NOT NULL,
  updated_at  timestamptz NOT NULL
);

-- Global by design: platform-wide flag overrides.
CREATE TABLE flag_overrides_global (
  key         text PRIMARY KEY,                      -- a FLAG_CATALOGUE key (checked in code)
  value       jsonb NOT NULL,                        -- boolean / string / number per the catalogue
  updated_by  uuid NOT NULL,
  updated_at  timestamptz NOT NULL
);

-- Tenant-owned: one academy's overrides. RLS ENABLE + FORCE, policy on app.tenant_id.
CREATE TABLE flag_overrides_tenant (
  tenant_id   uuid NOT NULL,
  key         text NOT NULL,
  value       jsonb NOT NULL,
  updated_by  uuid NOT NULL,
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, key)
);
CREATE INDEX IF NOT EXISTS flag_overrides_tenant_tenant_idx ON flag_overrides_tenant (tenant_id);
ALTER TABLE flag_overrides_tenant ENABLE ROW LEVEL SECURITY;
ALTER TABLE flag_overrides_tenant FORCE ROW LEVEL SECURITY;
CREATE POLICY flag_overrides_tenant_tenant_isolation ON flag_overrides_tenant
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY flag_overrides_tenant_migration_bypass ON flag_overrides_tenant
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Global by design: a user spans academies (like identity's account store). Read only for the
-- caller's own user id; written by Platform Operators only (code-enforced).
CREATE TABLE flag_overrides_user (
  user_id     uuid NOT NULL,
  key         text NOT NULL,
  value       jsonb NOT NULL,
  updated_by  uuid NOT NULL,
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (user_id, key)
);

-- Global, append-only: every override change with before / after (Requirement 4.4). Platform-
-- operator data: never served to an academy. A tenant-layer change also lands in that academy's
-- own audit log (`feature_flag.overridden`).
CREATE TABLE override_history (
  id               uuid PRIMARY KEY,                 -- UUIDv7
  layer            text NOT NULL CHECK (layer IN ('global', 'tenant', 'user')),
  subject          uuid NULL,                        -- tenant (tenant layer) / user (user layer)
  key              text NOT NULL,
  before           jsonb NULL,                       -- null = no override before
  after            jsonb NULL,                       -- null = override removed
  reason           text NOT NULL,
  actor            uuid NOT NULL,                    -- operator user
  idempotency_key  text NULL,
  at               timestamptz NOT NULL
);
CREATE INDEX override_history_key_idx ON override_history (key, at DESC);
CREATE OR REPLACE FUNCTION override_history_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'override_history is append-only'; END $$;
CREATE TRIGGER override_history_no_update BEFORE UPDATE OR DELETE ON override_history
  FOR EACH ROW EXECUTE FUNCTION override_history_append_only();
CREATE TRIGGER override_history_no_truncate BEFORE TRUNCATE ON override_history
  FOR EACH STATEMENT EXECUTE FUNCTION override_history_append_only();
