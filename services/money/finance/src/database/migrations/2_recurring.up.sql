-- Recurring expenses (rent, utilities, subscriptions): a template raises a submitted expense on
-- each due date (startsOn + n × cadence, never before it is due). Raised expenses carry the
-- template's id; past occurrences are history — an edit changes future ones only.
-- Tenant isolation: RLS ENABLE + FORCE; scoped to the branch (cost centre) like expenses.

ALTER TABLE expenses ADD COLUMN recurring_id text NULL;  -- rex_… (the template that raised it)

CREATE TABLE recurring_expenses (
  id             text PRIMARY KEY,               -- rex_… (plain string public id)
  tenant_id      uuid NOT NULL,
  scope_id       uuid NOT NULL,                  -- cost centre (branch)
  scope_path     ltree NOT NULL,
  category_id    uuid NOT NULL,
  payee_kind     text NOT NULL,                  -- vendor | staff
  payee_id       text NOT NULL,                  -- ven_… / stf_…
  payee_user_id  uuid NULL,                      -- the reimbursed staff member's user (four eyes)
  description    text NOT NULL,
  currency       text NOT NULL,
  total_minor    bigint NOT NULL,
  vat_rate_bps   integer NOT NULL,
  cadence        text NOT NULL,                  -- monthly | quarterly | yearly
  starts_on      date NOT NULL,
  ends_on        date NULL,
  generated      integer NOT NULL,               -- occurrences already raised
  active         boolean NOT NULL,
  created_by     uuid NOT NULL,
  updated_at     timestamptz NOT NULL,
  CONSTRAINT recurring_expenses_total CHECK (total_minor > 0)
);
CREATE INDEX IF NOT EXISTS recurring_expenses_tenant_idx ON recurring_expenses (tenant_id);
CREATE INDEX IF NOT EXISTS recurring_expenses_scope_path_gist ON recurring_expenses USING GIST (scope_path);
ALTER TABLE recurring_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE recurring_expenses FORCE ROW LEVEL SECURITY;
CREATE POLICY recurring_expenses_tenant_isolation ON recurring_expenses
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY recurring_expenses_migration_bypass ON recurring_expenses
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
