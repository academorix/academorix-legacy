-- Refund read model (S.82), fed by commerce `refund-changed` v1: one row per refund, its latest
-- state. Finance analytics count processed refunds by the day they were processed. Ids + money only.
CREATE TABLE rpt_refunds (
  refund_id     uuid PRIMARY KEY,                  -- rfd_…
  tenant_id     uuid NOT NULL,
  invoice_id    uuid NULL,
  amount_minor  int NOT NULL,
  currency      text NOT NULL,
  status        text NOT NULL,                     -- requested | processed | rejected | failed
  processed_at  timestamptz NULL,
  updated_at    timestamptz NOT NULL
);

-- rpt_refunds: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS rpt_refunds_tenant_idx ON rpt_refunds (tenant_id);
ALTER TABLE rpt_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE rpt_refunds FORCE ROW LEVEL SECURITY;
CREATE POLICY rpt_refunds_tenant_isolation ON rpt_refunds
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY rpt_refunds_migration_bypass ON rpt_refunds
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
