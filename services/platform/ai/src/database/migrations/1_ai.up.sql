-- ai: the platform AI engine's own state. Neither table ever stores a prompt or an output.
--   ai_settings  per-academy enablement (the kill switch), provider and optional monthly cap.
--                No row = the engine is off for that academy.
--   ai_usage     append-only metering, one row per model call: who, which capability, which
--                provider/model, token counts, how many values were redacted and how many
--                records the context named, and the outcome. The month's total is derived
--                (count of rows), never a mutable balance.
-- Tenant isolation: both tables are tenant-owned (RLS ENABLE + FORCE, policy on
-- app.tenant_id; template: @academorix/db tenantTableSql).

CREATE TABLE ai_settings (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL,
  enabled      boolean NOT NULL,
  provider     text NOT NULL,                       -- bedrock | anthropic
  monthly_cap  integer NULL,                        -- calls per calendar month; NULL = no cap
  updated_by   uuid NOT NULL,                       -- usr_…
  updated_at   timestamptz NOT NULL,
  CONSTRAINT ai_settings_provider_chk CHECK (provider IN ('bedrock', 'anthropic')),
  CONSTRAINT ai_settings_cap_chk CHECK (monthly_cap IS NULL OR monthly_cap >= 0)
);
CREATE UNIQUE INDEX ai_settings_tenant_uidx ON ai_settings (tenant_id);

CREATE TABLE ai_usage (
  id               uuid PRIMARY KEY,                -- aic_…
  tenant_id        uuid NOT NULL,
  user_id          uuid NOT NULL,                   -- usr_… (the caller)
  capability       text NOT NULL,
  provider         text NOT NULL,
  model            text NOT NULL,
  input_tokens     integer NOT NULL,
  output_tokens    integer NOT NULL,
  redactions       integer NOT NULL,
  context_records  integer NOT NULL,
  outcome          text NOT NULL,                   -- ok | error
  created_at       timestamptz NOT NULL
);
CREATE INDEX ai_usage_tenant_created_idx ON ai_usage (tenant_id, created_at DESC);

-- ai_settings: RLS (tenantTableSql)
ALTER TABLE ai_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_settings_tenant_isolation ON ai_settings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ai_settings_migration_bypass ON ai_settings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ai_usage: RLS (tenantTableSql)
ALTER TABLE ai_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_usage FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_usage_tenant_isolation ON ai_usage
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ai_usage_migration_bypass ON ai_usage
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
