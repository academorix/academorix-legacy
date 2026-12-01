-- AI top-up packs (row 20.32, docs/standards/AI.md §4.2): credits an academy bought once on the PLATFORM
-- Stripe account, spent after the plan's monthly allowance, oldest-expiring first.
--
--   credits / used   what the pack gave and how many the AI gate spent (never more than credits)
--   amount_minor     what was paid, integer minor units of `currency`
--   source_ref       the paid Checkout Session (cs_…) — unique, so a replayed webhook grants once
--   purchased_by     the user (usr_…) who started the checkout; NULL when unknown
--   expires_at       purchased_at + 12 months
--
-- Ids, counts and money only. Tenant-owned: RLS ENABLE + FORCE.
CREATE TABLE ai_credit_top_ups (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL,
  pack          text NOT NULL,
  credits       integer NOT NULL CHECK (credits > 0),
  used          integer NOT NULL DEFAULT 0 CHECK (used >= 0 AND used <= credits),
  amount_minor  bigint NOT NULL CHECK (amount_minor >= 0),
  currency      text NOT NULL,
  source_ref    text NOT NULL UNIQUE,
  purchased_by  text NULL,
  purchased_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL
);

CREATE INDEX ai_credit_top_ups_open ON ai_credit_top_ups (tenant_id, expires_at)
  WHERE used < credits;

ALTER TABLE ai_credit_top_ups ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_credit_top_ups FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_credit_top_ups_tenant_isolation ON ai_credit_top_ups
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ai_credit_top_ups_migration_bypass ON ai_credit_top_ups
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
