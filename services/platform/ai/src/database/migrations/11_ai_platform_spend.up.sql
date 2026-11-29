-- The platform's AI spend this month (CTO 2026-11-25: a monthly ceiling under the owner's
-- Anthropic workspace limit; `ai.budget.monthlyCapMicros`, budget.ts). Not tenant data: one row
-- per calendar month (UTC) holding the provider cost of every metered call, every academy and the
-- platform buckets together, in integer micro-US$. No user, academy, prompt or output. Code-enforced
-- access like `ai_platform_usage` (only the engine writes it; it is never served to a member).
CREATE TABLE ai_platform_spend (
  month        text PRIMARY KEY,                     -- YYYY-MM (UTC)
  cost_micros  bigint NOT NULL,
  updated_at   timestamptz NOT NULL,
  CONSTRAINT ai_platform_spend_month_chk CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT ai_platform_spend_cost_chk CHECK (cost_micros >= 0)
);

-- Which 80% / 100% platform spend alerts were sent: one row per (month, threshold), so each goes
-- out once (as `ai_credit_alerts` does per academy).
CREATE TABLE ai_platform_budget_alerts (
  id          uuid PRIMARY KEY,
  month       text NOT NULL,
  threshold   integer NOT NULL,
  sent_at     timestamptz NOT NULL,
  CONSTRAINT ai_platform_budget_alerts_month_chk CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT ai_platform_budget_alerts_threshold_chk CHECK (threshold IN (80, 100))
);
CREATE UNIQUE INDEX ai_platform_budget_alerts_key_uidx ON ai_platform_budget_alerts (month, threshold);
