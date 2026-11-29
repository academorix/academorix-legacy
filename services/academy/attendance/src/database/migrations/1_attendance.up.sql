-- attendance: registers (one per session), marks, durable idempotency keys.
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db tenantTableSql).

CREATE EXTENSION IF NOT EXISTS ltree;

CREATE TABLE registers (
  event_id      uuid PRIMARY KEY,                  -- = scheduling's session id (evt_…)
  tenant_id     uuid NOT NULL,
  scope_id      uuid NOT NULL,                     -- the team node
  scope_path    ltree NOT NULL,
  team_id       uuid NOT NULL,
  state         text NOT NULL,                     -- draft | submitted | confirmed (locked)
  submitted_by  uuid NULL,
  submitted_at  timestamptz NULL,
  confirmed_by  uuid NULL,
  confirmed_at  timestamptz NULL,
  version       int NOT NULL,                      -- optimistic lock; bumped on every save
  created_at    timestamptz NOT NULL,
  updated_at    timestamptz NOT NULL
);

CREATE TABLE marks (
  event_id      uuid NOT NULL,
  athlete_id    uuid NOT NULL,
  tenant_id     uuid NOT NULL,
  scope_id      uuid NOT NULL,
  scope_path    ltree NOT NULL,
  status        text NOT NULL,                     -- present | late | absent | excused
  method        text NOT NULL,                     -- manual | qr | nfc | self
  note          text NULL,                         -- short reason ("dentist"); no medical detail
  minutes_late  int NULL,
  updated_by    uuid NOT NULL,
  updated_at    timestamptz NOT NULL,
  PRIMARY KEY (event_id, athlete_id)
);
CREATE INDEX marks_athlete_idx ON marks (athlete_id);

CREATE TABLE idempotency_keys (
  op          text NOT NULL,
  key         text NOT NULL,
  tenant_id   uuid NOT NULL,
  response    jsonb NOT NULL,
  created_at  timestamptz NOT NULL,
  PRIMARY KEY (op, key, tenant_id)
);

-- registers: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS registers_tenant_idx ON registers (tenant_id);
CREATE INDEX IF NOT EXISTS registers_scope_path_gist ON registers USING GIST (scope_path);
ALTER TABLE registers ENABLE ROW LEVEL SECURITY;
ALTER TABLE registers FORCE ROW LEVEL SECURITY;
CREATE POLICY registers_tenant_isolation ON registers
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY registers_migration_bypass ON registers
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- marks: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS marks_tenant_idx ON marks (tenant_id);
CREATE INDEX IF NOT EXISTS marks_scope_path_gist ON marks USING GIST (scope_path);
ALTER TABLE marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE marks FORCE ROW LEVEL SECURITY;
CREATE POLICY marks_tenant_isolation ON marks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY marks_migration_bypass ON marks
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- idempotency_keys: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS idempotency_keys_tenant_idx ON idempotency_keys (tenant_id);
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY idempotency_keys_tenant_isolation ON idempotency_keys
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY idempotency_keys_migration_bypass ON idempotency_keys
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

