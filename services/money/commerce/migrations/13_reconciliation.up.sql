-- Row 2.46: Stripe ↔ ledger reconciliation of the academy's connected account (ADR 0006). One row
-- per (tenant, day, currency) from the daily `commerce-reconcile` cron: Stripe's balance (available
-- + pending) against the ledger's `cash` minus payouts still in transit, and the provider refs
-- Stripe or our tables know of that the ledger has no posting for. Ids and amounts only.
CREATE TABLE reconciliation_runs (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL,
  account_ref    text NOT NULL,                  -- acct_…
  day            date NOT NULL,
  currency       text NOT NULL,
  stripe_minor   bigint NOT NULL,                -- available + pending on Stripe
  ledger_minor   bigint NOT NULL,                -- ledger cash − payouts in transit
  drift_minor    bigint NOT NULL,                -- stripe − ledger; 0 = reconciled
  unmatched_refs text[] NOT NULL,                -- pi_… / re_… / po_… with no matching posting
  created_at     timestamptz NOT NULL,
  CONSTRAINT reconciliation_runs_day UNIQUE (tenant_id, day, currency)
);
CREATE INDEX reconciliation_runs_latest_idx ON reconciliation_runs (tenant_id, currency, created_at DESC);
ALTER TABLE reconciliation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE reconciliation_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY reconciliation_runs_tenant_isolation ON reconciliation_runs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY reconciliation_runs_migration_bypass ON reconciliation_runs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
