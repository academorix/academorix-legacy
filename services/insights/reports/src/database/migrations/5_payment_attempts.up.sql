-- Payment attempt read model (row 2.20), fed by commerce `payment-attempt-recorded` v1: one row
-- per provider outcome for a payment intent (succeeded / failed). Finance analytics turn them into
-- the card payment success rate (ANALYTICS.md `fin.card_success_rate`). Ids + an outcome + money
-- in integer minor units only; the decline code is the provider's own, never card data.
CREATE TABLE rpt_payment_attempts (
  attempt_id    uuid PRIMARY KEY,                  -- pat_…
  tenant_id     uuid NOT NULL,
  invoice_id    uuid NOT NULL,
  outcome       text NOT NULL,                     -- succeeded | failed
  decline_code  text NULL,
  amount_minor  bigint NOT NULL,
  currency      text NOT NULL,
  attempted_at  timestamptz NOT NULL,
  CONSTRAINT rpt_payment_attempts_outcome_check CHECK (outcome IN ('succeeded', 'failed'))
);
CREATE INDEX rpt_payment_attempts_time_idx ON rpt_payment_attempts (tenant_id, attempted_at);

-- rpt_payment_attempts: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS rpt_payment_attempts_tenant_idx ON rpt_payment_attempts (tenant_id);
ALTER TABLE rpt_payment_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE rpt_payment_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY rpt_payment_attempts_tenant_isolation ON rpt_payment_attempts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY rpt_payment_attempts_migration_bypass ON rpt_payment_attempts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
