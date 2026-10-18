-- attendance: gate check-in (blueprint §13.7) — access credentials (wristbands / cards / QR),
-- gates on a branch, and the append-only tap log. The UID is not a secret (anyone can read a
-- band); only its SHA-256 is stored for lookup plus the last 4 for display.
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db tenantTableSql).

CREATE TABLE access_credentials (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL,
  scope_id      uuid NOT NULL,                     -- the academy root (works at every gate)
  scope_path    ltree NOT NULL,
  uid_hash      text NOT NULL,                     -- sha256 of the normalised UID
  uid_last4     text NOT NULL,
  kind          text NOT NULL,                     -- nfc | qr
  holder_kind   text NOT NULL,                     -- athlete | staff
  holder_id     text NOT NULL,                     -- ath_… | stf_…
  status        text NOT NULL,                     -- issued | active | lost | revoked | replaced
  replaced_by   uuid NULL,
  issued_by     uuid NOT NULL,
  created_at    timestamptz NOT NULL,
  updated_at    timestamptz NOT NULL
);
-- One live credential per UID per academy; a lost / revoked / replaced row keeps its history.
CREATE UNIQUE INDEX access_credentials_live_uid ON access_credentials (tenant_id, uid_hash)
  WHERE status IN ('issued', 'active');
CREATE INDEX access_credentials_holder_idx ON access_credentials (holder_id);

CREATE TABLE gates (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL,
  scope_id      uuid NOT NULL,                     -- the branch the gate stands at
  scope_path    ltree NOT NULL,
  label         text NOT NULL,
  status        text NOT NULL,                     -- active | archived
  created_at    timestamptz NOT NULL
);

CREATE TABLE checkin_logs (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL,
  scope_id       uuid NOT NULL,                    -- the gate's branch
  scope_path     ltree NOT NULL,
  gate_id        uuid NOT NULL,
  credential_id  uuid NOT NULL,
  holder_kind    text NOT NULL,
  holder_id      text NOT NULL,
  outcome        text NOT NULL,                    -- checked_in | already | no_session | refused
  event_id       uuid NULL,
  method         text NOT NULL,                    -- nfc | qr
  at             timestamptz NOT NULL
);
CREATE INDEX checkin_logs_credential_idx ON checkin_logs (credential_id, at DESC);

-- access_credentials: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS access_credentials_tenant_idx ON access_credentials (tenant_id);
CREATE INDEX IF NOT EXISTS access_credentials_scope_path_gist ON access_credentials USING GIST (scope_path);
ALTER TABLE access_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_credentials FORCE ROW LEVEL SECURITY;
CREATE POLICY access_credentials_tenant_isolation ON access_credentials
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY access_credentials_migration_bypass ON access_credentials
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- gates: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS gates_tenant_idx ON gates (tenant_id);
CREATE INDEX IF NOT EXISTS gates_scope_path_gist ON gates USING GIST (scope_path);
ALTER TABLE gates ENABLE ROW LEVEL SECURITY;
ALTER TABLE gates FORCE ROW LEVEL SECURITY;
CREATE POLICY gates_tenant_isolation ON gates
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY gates_migration_bypass ON gates
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- checkin_logs: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS checkin_logs_tenant_idx ON checkin_logs (tenant_id);
CREATE INDEX IF NOT EXISTS checkin_logs_scope_path_gist ON checkin_logs USING GIST (scope_path);
ALTER TABLE checkin_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE checkin_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY checkin_logs_tenant_isolation ON checkin_logs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY checkin_logs_migration_bypass ON checkin_logs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
