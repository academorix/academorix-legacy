-- Finance alerts: money facts a person must look at, written where the system finds them instead
-- of a log line (audit 1, B2 / L6). A succeeded card payment that could not be matched to an open
-- invoice (already paid, void, more than is due), a reconciliation drift, a dispute that moved
-- funds. Ids, integer minor units and a short reason: no card data, no payer name. A row is
-- written once per `dedupe_key` (a redelivered webhook or a re-run job writes nothing new) and is
-- resolved by staff with a note; it is never deleted.
CREATE TABLE finance_alerts (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL,
  kind          text NOT NULL,                  -- unmatched_payment | overpayment_credited | reconciliation_drift | dispute_funds | refund_payout_due
  provider_ref  text NULL,                      -- pi_… / dp_… the provider's id
  invoice_id    uuid NULL,
  payer_user_id uuid NULL,
  amount_minor  bigint NULL,
  currency      text NULL,
  detail        text NOT NULL,                  -- what happened and what was done, one sentence
  dedupe_key    text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  resolved_at   timestamptz NULL,
  resolved_by   uuid NULL,
  resolution    text NULL,
  CONSTRAINT finance_alerts_dedupe UNIQUE (tenant_id, dedupe_key)
);
CREATE INDEX finance_alerts_open_idx ON finance_alerts (tenant_id, created_at) WHERE resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS finance_alerts_tenant_idx ON finance_alerts (tenant_id);

-- finance_alerts: RLS (tenantTableSql)
ALTER TABLE finance_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_alerts FORCE ROW LEVEL SECURITY;
CREATE POLICY finance_alerts_tenant_isolation ON finance_alerts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY finance_alerts_migration_bypass ON finance_alerts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
