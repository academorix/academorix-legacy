-- AI credits ledger (ADR 0038, docs/plans/ai-credits-proposal.md). Counts and numbers only: no
-- prompt, output, question or name is stored in any of these columns or tables.
--
-- ai_usage gains what each row costs and what it is charged:
--   cost_micros      provider cost in whole micro-US$ (tokens × the model's price × 1.1 for the
--                    Claude API in the US + server tool uses), written for every outcome
--   credits          the row's share of its question's rounded credits (only `ok` rows > 0); the
--                    rows of one question (one turn_id, or one one-shot call) add up to it
--   price_version    the price table the row was charged with (prices.ts); NULL for older rows
--   conversation_id  the assistant thread the question belongs to, when there is one
--   source           which pool paid: plan | top_up
-- Older ok rows that were a credit (one-shot or step 1) are backfilled at 1 credit, so this
-- month's total carries over when `ai.credits.tokenPriced` turns on.
--
-- ai_usage_monthly keeps credits and cost totals after the fold (no user id, as before).
--
-- New tenant-owned tables (RLS ENABLE + FORCE, policy on app.tenant_id; template:
-- @academorix/db tenantTableSql):
--   ai_member_caps    an owner's per-member monthly cap override (credits; 0 = no cap). The
--                     academy-wide default is the setting `ai.credits.memberCap`.
--   ai_credit_alerts  which 80% / 100% alerts were sent: one row per (tenant, month, threshold),
--                     so each alert goes out once.
--   ai_credit_holds   a turn's 1-credit reservation from its start until its first step is
--                     metered, so parallel turns under the (tenant, month) lock never spend the
--                     same last credit twice. Expire after 10 minutes (a crashed turn).

ALTER TABLE ai_usage
  ADD COLUMN cost_micros     bigint  NOT NULL DEFAULT 0,
  ADD COLUMN credits         integer NOT NULL DEFAULT 0,
  ADD COLUMN price_version   text    NULL,
  ADD COLUMN conversation_id uuid    NULL,
  ADD COLUMN source          text    NOT NULL DEFAULT 'plan',
  ADD CONSTRAINT ai_usage_cost_chk CHECK (cost_micros >= 0 AND credits >= 0),
  ADD CONSTRAINT ai_usage_source_chk CHECK (source IN ('plan', 'top_up')),
  ADD CONSTRAINT ai_usage_credits_ok_chk CHECK (outcome = 'ok' OR credits = 0);

CREATE INDEX ai_usage_tenant_user_created_idx ON ai_usage (tenant_id, user_id, created_at DESC);

-- Backfill: answers metered before this migration were one credit each (C2).
SELECT set_config('app.bypass_rls', 'on', false);
UPDATE ai_usage SET credits = 1 WHERE outcome = 'ok' AND (step IS NULL OR step = 1);
SELECT set_config('app.bypass_rls', '', false);

ALTER TABLE ai_usage_monthly
  ADD COLUMN credits     integer NOT NULL DEFAULT 0,
  ADD COLUMN cost_micros bigint  NOT NULL DEFAULT 0,
  ADD CONSTRAINT ai_usage_monthly_cost_chk CHECK (credits >= 0 AND cost_micros >= 0);

CREATE TABLE ai_member_caps (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  user_id     uuid NOT NULL,                        -- usr_… (the member the cap is for)
  cap         integer NOT NULL,                     -- credits per month; 0 = no cap
  updated_by  uuid NOT NULL,                        -- usr_…
  updated_at  timestamptz NOT NULL,
  CONSTRAINT ai_member_caps_cap_chk CHECK (cap >= 0 AND cap <= 1000000)
);
CREATE UNIQUE INDEX ai_member_caps_tenant_user_uidx ON ai_member_caps (tenant_id, user_id);

CREATE TABLE ai_credit_alerts (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  month       text NOT NULL,                        -- YYYY-MM (UTC)
  threshold   integer NOT NULL,                     -- 80 | 100
  sent_at     timestamptz NOT NULL,
  CONSTRAINT ai_credit_alerts_month_chk CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT ai_credit_alerts_threshold_chk CHECK (threshold IN (80, 100))
);
CREATE UNIQUE INDEX ai_credit_alerts_key_uidx ON ai_credit_alerts (tenant_id, month, threshold);

CREATE TABLE ai_credit_holds (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  user_id     uuid NOT NULL,                        -- usr_…
  turn_id     uuid NULL,                            -- the product tool loop's question; NULL = one-shot
  source      text NOT NULL,                        -- plan | top_up
  created_at  timestamptz NOT NULL,
  expires_at  timestamptz NOT NULL,
  CONSTRAINT ai_credit_holds_source_chk CHECK (source IN ('plan', 'top_up'))
);
CREATE INDEX ai_credit_holds_tenant_expires_idx ON ai_credit_holds (tenant_id, expires_at);

-- ai_member_caps: RLS (tenantTableSql)
ALTER TABLE ai_member_caps ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_member_caps FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_member_caps_tenant_isolation ON ai_member_caps
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ai_member_caps_migration_bypass ON ai_member_caps
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ai_credit_alerts: RLS (tenantTableSql)
ALTER TABLE ai_credit_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_credit_alerts FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_credit_alerts_tenant_isolation ON ai_credit_alerts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ai_credit_alerts_migration_bypass ON ai_credit_alerts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ai_credit_holds: RLS (tenantTableSql)
ALTER TABLE ai_credit_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_credit_holds FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_credit_holds_tenant_isolation ON ai_credit_holds
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ai_credit_holds_migration_bypass ON ai_credit_holds
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
