-- Budgets (row 2.60b): an amount per branch (cost centre) × expense category × calendar month,
-- compared with the ledger's actuals on the finance overview. One row per branch × category ×
-- month (edited in place; amount 0 clears it). Tenant isolation: RLS ENABLE + FORCE; scoped to
-- the branch like expenses.

CREATE TABLE budgets (
  id             text PRIMARY KEY,               -- bud_… (plain string public id)
  tenant_id      uuid NOT NULL,
  scope_id       uuid NOT NULL,                  -- branch (cost centre)
  scope_path     ltree NOT NULL,
  category_id    uuid NOT NULL,
  category_code  text NOT NULL,                  -- ledger account expense:<code>
  period         text NOT NULL,                  -- YYYY-MM
  currency       text NOT NULL,
  amount_minor   bigint NOT NULL,
  updated_by     uuid NOT NULL,
  updated_at     timestamptz NOT NULL,
  CONSTRAINT budgets_amount CHECK (amount_minor >= 0),
  CONSTRAINT budgets_period CHECK (period ~ '^\d{4}-(0[1-9]|1[0-2])$')
);
CREATE UNIQUE INDEX IF NOT EXISTS budgets_cell_idx ON budgets (tenant_id, scope_id, category_id, period);
CREATE INDEX IF NOT EXISTS budgets_scope_path_gist ON budgets USING GIST (scope_path);
ALTER TABLE budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE budgets FORCE ROW LEVEL SECURITY;
CREATE POLICY budgets_tenant_isolation ON budgets
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY budgets_migration_bypass ON budgets
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
