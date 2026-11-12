-- ai_usage_monthly: monthly totals of AI calls per capability, provider and outcome (DPIA C7).
-- Per-call detail in ai_usage (who called, when) is folded into these totals after the academy's
-- retention.ai.usageMonths (default 13) and then deleted; the totals stay for billing. No user
-- id, prompt or output is kept here.
-- Tenant isolation: tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id; template:
-- @academorix/db tenantTableSql).

CREATE TABLE ai_usage_monthly (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL,
  month          text NOT NULL,                     -- YYYY-MM (UTC)
  capability     text NOT NULL,
  provider       text NOT NULL,
  outcome        text NOT NULL,                     -- ok | error
  calls          integer NOT NULL,
  input_tokens   integer NOT NULL,
  output_tokens  integer NOT NULL,
  CONSTRAINT ai_usage_monthly_month_chk CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT ai_usage_monthly_counts_chk CHECK (calls >= 0 AND input_tokens >= 0 AND output_tokens >= 0)
);
CREATE UNIQUE INDEX ai_usage_monthly_key_uidx
  ON ai_usage_monthly (tenant_id, month, capability, provider, outcome);

-- ai_usage_monthly: RLS (tenantTableSql)
ALTER TABLE ai_usage_monthly ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_usage_monthly FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_usage_monthly_tenant_isolation ON ai_usage_monthly
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ai_usage_monthly_migration_bypass ON ai_usage_monthly
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ─── global by design (ids only) ────────────────────────────────────────────────────────────
-- known_tenants: which academies the usage retention job visits (written with each usage row).
CREATE TABLE known_tenants (
  tenant_id     uuid PRIMARY KEY,
  first_seen_at timestamptz NOT NULL
);
-- Backfill from existing usage (RLS bypass for this statement only, as other backfills do).
SELECT set_config('app.bypass_rls', 'on', false);
INSERT INTO known_tenants (tenant_id, first_seen_at)
  SELECT DISTINCT tenant_id, now() FROM ai_usage
  ON CONFLICT DO NOTHING;
SELECT set_config('app.bypass_rls', '', false);
