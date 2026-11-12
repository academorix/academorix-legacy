-- Payment attempts (row 2.20, ANALYTICS.md `fin.card_success_rate`): one row per outcome the card
-- provider reported for a payment intent (`payment_intent.succeeded` / `.payment_failed`), so the
-- finance dashboard can show the card success rate. Money is integer minor units; the decline
-- code is the provider's own code (no card data, no payer name). One row per provider event
-- (an intent can fail, then succeed on another card): a redelivered webhook writes once.
CREATE TABLE payment_attempts (
  id                uuid PRIMARY KEY,            -- pat_…
  tenant_id         uuid NOT NULL,
  payment_intent_id uuid NOT NULL,               -- pit_…
  invoice_id        uuid NOT NULL,               -- inv_…
  provider_ref      text NOT NULL,               -- pi_…
  provider_event    text NOT NULL,               -- evt_… (the webhook delivery that reported it)
  outcome           text NOT NULL,               -- succeeded | failed
  decline_code      text NULL,                   -- failed only
  amount_minor      bigint NOT NULL,
  currency          text NOT NULL,
  attempted_at      timestamptz NOT NULL,
  CONSTRAINT payment_attempts_outcome_check CHECK (outcome IN ('succeeded', 'failed')),
  CONSTRAINT payment_attempts_event_key UNIQUE (tenant_id, provider_event)
);
CREATE INDEX payment_attempts_invoice_idx ON payment_attempts (tenant_id, invoice_id);
CREATE INDEX payment_attempts_time_idx ON payment_attempts (tenant_id, attempted_at);
CREATE INDEX IF NOT EXISTS payment_attempts_tenant_idx ON payment_attempts (tenant_id);

-- payment_attempts: RLS (tenantTableSql)
ALTER TABLE payment_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_attempts_tenant_isolation ON payment_attempts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY payment_attempts_migration_bypass ON payment_attempts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
