-- settings (spec 049): Setting Values per scope, their history, and tenant-provided secrets.
--
-- Tenant-owned (RLS ENABLE + FORCE on app.tenant_id): scope_values (tenant / node / per-tenant
-- user values), value_history (append-only, 7-year retention), secret_values (ciphertext only),
-- tenant_data_keys (each academy's data key, wrapped by the SettingsEnvelopeKey secret).
-- Global by design: platform_values (Operator Flag writes, code-enforced), user_values (a
-- person's own preferences across academies, code-enforced owner-only), global_history
-- (append-only history of both).
--
-- Every write takes the next value of settings_seq: the Effective Set version is the maximum
-- seq in its chain, so any write or reset anywhere in a chain changes it. A reset keeps the
-- row as a tombstone (cleared = true) for the same reason; resolution ignores tombstones.

CREATE SEQUENCE settings_seq AS bigint;

CREATE TABLE platform_values (
  key         text PRIMARY KEY,
  value       jsonb NULL,                          -- NULL when cleared
  cleared     boolean NOT NULL,
  enforced    boolean NOT NULL,
  version     integer NOT NULL,                    -- per-row, +1 per write (optimistic concurrency)
  seq         bigint NOT NULL,                     -- settings_seq at the last write
  updated_by  text NOT NULL,                       -- usr_… of the operator
  updated_at  timestamptz NOT NULL
);

CREATE TABLE user_values (
  user_id     uuid NOT NULL,                       -- usr_…; owner-only (code)
  key         text NOT NULL,
  value       jsonb NULL,
  cleared     boolean NOT NULL,
  version     integer NOT NULL,
  seq         bigint NOT NULL,
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (user_id, key)
);

CREATE TABLE global_history (
  id          uuid PRIMARY KEY,
  layer       text NOT NULL,                       -- platform | user
  ref         text NOT NULL,                       -- '' | user uuid
  key         text NOT NULL,
  before      jsonb NULL,                          -- masked by sensitivity
  after       jsonb NULL,
  version     integer NOT NULL,
  actor       text NOT NULL,
  at          timestamptz NOT NULL
);
CREATE INDEX global_history_key_idx ON global_history (layer, ref, key, at);

CREATE TABLE scope_values (
  tenant_id   uuid NOT NULL,
  scope_kind  text NOT NULL,                       -- tenant | node | user
  scope_ref   text NOT NULL,                       -- '' | node uuid | user uuid
  key         text NOT NULL,
  value       jsonb NULL,
  cleared     boolean NOT NULL,
  enforced    boolean NOT NULL,
  version     integer NOT NULL,
  seq         bigint NOT NULL,
  updated_by  text NOT NULL,
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, scope_kind, scope_ref, key),
  CONSTRAINT scope_values_kind_check CHECK (scope_kind IN ('tenant', 'node', 'user'))
);

CREATE TABLE value_history (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  scope_kind  text NOT NULL,
  scope_ref   text NOT NULL,
  key         text NOT NULL,
  before      jsonb NULL,                          -- masked by sensitivity
  after       jsonb NULL,
  version     integer NOT NULL,
  actor       text NOT NULL,
  at          timestamptz NOT NULL
);
CREATE INDEX value_history_key_idx ON value_history (tenant_id, key, at);

CREATE TABLE secret_values (
  tenant_id   uuid NOT NULL,
  key         text NOT NULL,
  ciphertext  text NULL,                           -- AES-256-GCM under the tenant data key; NULL = cleared
  seq         bigint NOT NULL,
  set_by      text NOT NULL,
  set_at      timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, key)
);

CREATE TABLE tenant_data_keys (
  tenant_id    uuid PRIMARY KEY,
  wrapped_key  text NOT NULL,                      -- the data key sealed by SettingsEnvelopeKey
  kek_id       text NOT NULL,                      -- keyring id that sealed it (rotation)
  created_at   timestamptz NOT NULL
);

-- Append-only history -----------------------------------------------------------------------

CREATE OR REPLACE FUNCTION value_history_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'value_history is append-only'; END $$;
CREATE TRIGGER value_history_no_update BEFORE UPDATE OR DELETE ON value_history FOR EACH ROW EXECUTE FUNCTION value_history_append_only();
CREATE TRIGGER value_history_no_truncate BEFORE TRUNCATE ON value_history FOR EACH STATEMENT EXECUTE FUNCTION value_history_append_only();

CREATE OR REPLACE FUNCTION global_history_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'global_history is append-only'; END $$;
CREATE TRIGGER global_history_no_update BEFORE UPDATE OR DELETE ON global_history FOR EACH ROW EXECUTE FUNCTION global_history_append_only();
CREATE TRIGGER global_history_no_truncate BEFORE TRUNCATE ON global_history FOR EACH STATEMENT EXECUTE FUNCTION global_history_append_only();

-- scope_values: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS scope_values_tenant_idx ON scope_values (tenant_id);
ALTER TABLE scope_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE scope_values FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_values_tenant_isolation ON scope_values
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY scope_values_migration_bypass ON scope_values
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- value_history: RLS (tenantTableSql, no bypass: append-only)
CREATE INDEX IF NOT EXISTS value_history_tenant_idx ON value_history (tenant_id);
ALTER TABLE value_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE value_history FORCE ROW LEVEL SECURITY;
CREATE POLICY value_history_tenant_isolation ON value_history
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- secret_values: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS secret_values_tenant_idx ON secret_values (tenant_id);
ALTER TABLE secret_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE secret_values FORCE ROW LEVEL SECURITY;
CREATE POLICY secret_values_tenant_isolation ON secret_values
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY secret_values_migration_bypass ON secret_values
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- tenant_data_keys: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS tenant_data_keys_tenant_idx ON tenant_data_keys (tenant_id);
ALTER TABLE tenant_data_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_data_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_data_keys_tenant_isolation ON tenant_data_keys
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY tenant_data_keys_migration_bypass ON tenant_data_keys
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
