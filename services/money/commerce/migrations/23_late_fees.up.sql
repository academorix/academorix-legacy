-- Settings audit 2026-10-18, slice 3: one late fee per overdue invoice. The fee is its own new
-- invoice (the overdue one is never changed or renumbered); this row is the once-only guard.
CREATE TABLE IF NOT EXISTS late_fees (
  tenant_id      uuid NOT NULL,
  invoice_id     uuid NOT NULL,          -- the overdue invoice
  fee_invoice_id uuid,                   -- the invoice that carries the fee
  amount_minor   bigint NOT NULL,
  charged_on     date NOT NULL,
  PRIMARY KEY (tenant_id, invoice_id)
);
CREATE INDEX IF NOT EXISTS late_fees_tenant_idx ON late_fees (tenant_id);
ALTER TABLE late_fees ENABLE ROW LEVEL SECURITY;
ALTER TABLE late_fees FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS late_fees_tenant_isolation ON late_fees;
CREATE POLICY late_fees_tenant_isolation ON late_fees
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
DROP POLICY IF EXISTS late_fees_migration_bypass ON late_fees;
CREATE POLICY late_fees_migration_bypass ON late_fees
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
