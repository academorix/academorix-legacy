-- Metering for every channel and outside assistant (ACA-2751; channel-metering-rule.ts).
--
--   ai_usage.channel          which channel a model call served: in_app (default, every row so
--                             far) | whatsapp | telegram | email | apple | brief. Named by the
--                             calling service on ai.generate / ai.step; the credits, caps and the
--                             platform budget check are the in-app ones.
--   ai_usage_monthly.channel  kept by the retention fold, so channel totals survive it; the
--                             fold's key gains the channel.
--   ai_outside_calls          outside-assistant MCP calls, COUNTED and never charged: one row per
--                             (member, app, month) with how many ran and how many were refused.
--                             The app is its client id and public name; never a tool's arguments
--                             or output.
--   ai_channel_costs          what one send on a chat app or email cost the platform, per academy:
--                             channel, kind (session | utility_template | message), the provider's
--                             message id or our run id (idempotency), message count, integer
--                             micro-US$ and the price version. Never a number, address or body.
--
-- Tenant isolation: both new tables are tenant-owned (RLS ENABLE + FORCE, policy on
-- app.tenant_id; template: @academorix/db tenantTableSql). Additive: no existing row changes
-- apart from the new column's default.

ALTER TABLE ai_usage ADD COLUMN channel text NOT NULL DEFAULT 'in_app';
ALTER TABLE ai_usage
  ADD CONSTRAINT ai_usage_channel_chk
  CHECK (channel IN ('in_app', 'whatsapp', 'telegram', 'email', 'apple', 'brief'));

ALTER TABLE ai_usage_monthly ADD COLUMN channel text NOT NULL DEFAULT 'in_app';
ALTER TABLE ai_usage_monthly
  ADD CONSTRAINT ai_usage_monthly_channel_chk
  CHECK (channel IN ('in_app', 'whatsapp', 'telegram', 'email', 'apple', 'brief'));
DROP INDEX IF EXISTS ai_usage_monthly_key_uidx;
CREATE UNIQUE INDEX ai_usage_monthly_key_uidx
  ON ai_usage_monthly (tenant_id, month, capability, provider, outcome, channel);

CREATE TABLE ai_outside_calls (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL,
  user_id      uuid NOT NULL,                      -- usr_… (the member whose grant called)
  client_id    text NOT NULL,                      -- the app's client id, or personal_token
  client_name  text NULL,                          -- the app's public name, when the grant has one
  month        text NOT NULL,                      -- YYYY-MM (UTC)
  calls        integer NOT NULL DEFAULT 0,
  refused      integer NOT NULL DEFAULT 0,
  updated_at   timestamptz NOT NULL,
  CONSTRAINT ai_outside_calls_month_chk CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT ai_outside_calls_counts_chk CHECK (calls >= 0 AND refused >= 0),
  CONSTRAINT ai_outside_calls_client_chk CHECK (char_length(client_id) BETWEEN 1 AND 200),
  CONSTRAINT ai_outside_calls_name_chk CHECK (client_name IS NULL OR char_length(client_name) <= 80)
);
-- One live counter per (member, app, month). An erased member's rows move to the zero user
-- (member-erasure.ts) and leave this index, so they never collide.
CREATE UNIQUE INDEX ai_outside_calls_key_uidx
  ON ai_outside_calls (tenant_id, user_id, client_id, month)
  WHERE user_id <> '00000000-0000-0000-0000-000000000000';
CREATE INDEX ai_outside_calls_month_idx ON ai_outside_calls (tenant_id, month);

CREATE TABLE ai_channel_costs (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL,
  channel        text NOT NULL,
  kind           text NOT NULL,
  ref_id         text NOT NULL,
  messages       integer NOT NULL,
  cost_micros    bigint NOT NULL,
  price_version  text NOT NULL,
  created_at     timestamptz NOT NULL,
  CONSTRAINT ai_channel_costs_channel_chk CHECK (channel IN ('whatsapp', 'telegram', 'email', 'apple')),
  CONSTRAINT ai_channel_costs_kind_chk CHECK (kind IN ('session', 'utility_template', 'message')),
  CONSTRAINT ai_channel_costs_ref_chk CHECK (char_length(ref_id) BETWEEN 1 AND 200),
  CONSTRAINT ai_channel_costs_counts_chk CHECK (messages >= 0 AND cost_micros >= 0)
);
-- One row per send: a redelivered record of the same provider message adds nothing.
CREATE UNIQUE INDEX ai_channel_costs_ref_uidx ON ai_channel_costs (tenant_id, channel, ref_id);
CREATE INDEX ai_channel_costs_created_idx ON ai_channel_costs (tenant_id, created_at DESC);

-- ai_outside_calls: RLS (tenantTableSql)
ALTER TABLE ai_outside_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_outside_calls FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_outside_calls_tenant_isolation ON ai_outside_calls
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ai_outside_calls_migration_bypass ON ai_outside_calls
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ai_channel_costs: RLS (tenantTableSql)
ALTER TABLE ai_channel_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_channel_costs FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_channel_costs_tenant_isolation ON ai_channel_costs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ai_channel_costs_migration_bypass ON ai_channel_costs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
