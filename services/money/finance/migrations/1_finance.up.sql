-- finance: expenses (four eyes, VAT reclaim), vendors + categories, pay profiles (bank details —
-- PII), pay runs (payslips from delivered sessions), bank CSV / WPS exports, P&L from the ledger.
-- Money movements post to the ONE ledger in the commerce service (internal postLedger), staged
-- here in `ledger_postings` in the same transaction as the record change and delivered after
-- commit (retried by a cron). Tenant isolation: RLS ENABLE + FORCE everywhere below.

CREATE EXTENSION IF NOT EXISTS ltree;

-- Tenants seen (the retry cron iterates them). Ids only — global by design.
CREATE TABLE known_tenants (
  tenant_id     uuid PRIMARY KEY,
  root_path     ltree NULL,
  first_seen_at timestamptz NOT NULL
);

CREATE TABLE financial_idempotency (
  tenant_id    uuid NOT NULL,
  op           text NOT NULL,
  key          text NOT NULL,
  request_hash text NOT NULL,
  response     jsonb NOT NULL,
  created_at   timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, op, key)
);
CREATE INDEX IF NOT EXISTS financial_idempotency_tenant_idx ON financial_idempotency (tenant_id);
ALTER TABLE financial_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_idempotency FORCE ROW LEVEL SECURITY;
CREATE POLICY financial_idempotency_tenant_isolation ON financial_idempotency
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY financial_idempotency_migration_bypass ON financial_idempotency
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- audit.recorded messages staged in the write's transaction (published after commit / by cron).
CREATE TABLE outbox (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL,
  topic        text NOT NULL,                    -- audit-recorded
  message      jsonb NOT NULL,
  created_at   timestamptz NOT NULL,
  published_at timestamptz NULL
);
CREATE INDEX outbox_pending_idx ON outbox (tenant_id, created_at) WHERE published_at IS NULL;
CREATE INDEX IF NOT EXISTS outbox_tenant_idx ON outbox (tenant_id);
ALTER TABLE outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY outbox_tenant_isolation ON outbox
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY outbox_migration_bypass ON outbox
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Postings for the commerce ledger, staged with the record change; delivered idempotently
-- (commerce dedupes on `key`) after commit; a cron retries anything still pending.
CREATE TABLE ledger_postings (
  tenant_id   uuid NOT NULL,
  key         text NOT NULL,                     -- expense_accrued:exp_… / payroll_paid:prn_…:<branch>
  kind        text NOT NULL,
  memo        text NOT NULL,
  entries     jsonb NOT NULL,                    -- [{account, amountMinor, currency}] (balanced)
  expense_id  uuid NULL,
  pay_run_id  uuid NULL,
  cost_centre text NULL,
  state       text NOT NULL,                     -- pending | posted
  attempts    integer NOT NULL,
  last_error  text NULL,
  created_at  timestamptz NOT NULL,
  posted_at   timestamptz NULL,
  PRIMARY KEY (tenant_id, key)
);
CREATE INDEX IF NOT EXISTS ledger_postings_tenant_idx ON ledger_postings (tenant_id);
ALTER TABLE ledger_postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_postings FORCE ROW LEVEL SECURITY;
CREATE POLICY ledger_postings_tenant_isolation ON ledger_postings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ledger_postings_migration_bypass ON ledger_postings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE finance_settings (
  tenant_id  uuid PRIMARY KEY,
  settings   jsonb NOT NULL,                     -- expense policy, WPS employer id + routing code
  updated_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS finance_settings_tenant_idx ON finance_settings (tenant_id);
ALTER TABLE finance_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY finance_settings_tenant_isolation ON finance_settings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY finance_settings_migration_bypass ON finance_settings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE counters (
  tenant_id uuid NOT NULL,
  kind      text NOT NULL,                       -- expense | pay_run
  next      bigint NOT NULL,
  PRIMARY KEY (tenant_id, kind)
);
CREATE INDEX IF NOT EXISTS counters_tenant_idx ON counters (tenant_id);
ALTER TABLE counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE counters FORCE ROW LEVEL SECURITY;
CREATE POLICY counters_tenant_isolation ON counters
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY counters_migration_bypass ON counters
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE expense_categories (
  id              uuid PRIMARY KEY,              -- exc_…
  tenant_id       uuid NOT NULL,
  code            text NOT NULL,                 -- ledger account expense:<code>
  name            text NOT NULL,
  vat_reclaimable boolean NOT NULL,
  archived        boolean NOT NULL,
  CONSTRAINT expense_categories_code_key UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS expense_categories_tenant_idx ON expense_categories (tenant_id);
ALTER TABLE expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_categories FORCE ROW LEVEL SECURITY;
CREATE POLICY expense_categories_tenant_isolation ON expense_categories
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY expense_categories_migration_bypass ON expense_categories
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE vendors (
  id                  uuid PRIMARY KEY,          -- ven_…
  tenant_id           uuid NOT NULL,
  name                text NOT NULL,
  tax_number          text NULL,                 -- TRN / VAT number; null = not VAT-registered
  default_category_id uuid NULL,
  archived            boolean NOT NULL
);
CREATE INDEX IF NOT EXISTS vendors_tenant_idx ON vendors (tenant_id);
ALTER TABLE vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendors FORCE ROW LEVEL SECURITY;
CREATE POLICY vendors_tenant_isolation ON vendors
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY vendors_migration_bypass ON vendors
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE expenses (
  id              uuid PRIMARY KEY,              -- exp_…
  tenant_id       uuid NOT NULL,
  scope_id        uuid NOT NULL,                 -- cost centre (branch)
  scope_path      ltree NOT NULL,
  number          text NOT NULL,
  category_id     uuid NOT NULL,
  category_code   text NOT NULL,
  payee_kind      text NOT NULL,                 -- vendor | staff
  payee_id        text NOT NULL,                 -- ven_… / stf_…
  payee_user_id   uuid NULL,                     -- the reimbursed staff member's user (four eyes)
  description     text NOT NULL,
  incurred_on     date NOT NULL,
  currency        text NOT NULL,
  net_minor       bigint NOT NULL,
  vat_minor       bigint NOT NULL,
  vat_rate_bps    integer NOT NULL,
  vat_reclaimable boolean NOT NULL,              -- decided at submission (tax invoice + registered supplier + category)
  total_minor     bigint NOT NULL,
  receipt         jsonb NULL,                    -- FileRef (platform files later)
  status          text NOT NULL,                 -- submitted | approved | rejected | paid
  submitted_by    uuid NOT NULL,
  submitted_at    timestamptz NOT NULL,
  decided_by      uuid NULL,
  decided_at      timestamptz NULL,
  decision_note   text NULL,
  paid_by         uuid NULL,
  paid_at         timestamptz NULL,
  CONSTRAINT expenses_number_key UNIQUE (tenant_id, number),
  CONSTRAINT expenses_split CHECK (net_minor + vat_minor = total_minor)
);
CREATE INDEX IF NOT EXISTS expenses_tenant_idx ON expenses (tenant_id);
CREATE INDEX IF NOT EXISTS expenses_scope_path_gist ON expenses USING GIST (scope_path);
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses FORCE ROW LEVEL SECURITY;
CREATE POLICY expenses_tenant_isolation ON expenses
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY expenses_migration_bypass ON expenses
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Pay profiles. `bank` (IBAN, account name) and `wps_person_id` are PII: reads mask them; the
-- full values leave only inside a bank / WPS export (payroll.export, audited).
CREATE TABLE pay_profiles (
  id                  uuid PRIMARY KEY,          -- ppf_…
  tenant_id           uuid NOT NULL,
  scope_id            uuid NOT NULL,             -- cost centre (branch)
  scope_path          ltree NOT NULL,
  staff_id            uuid NOT NULL,             -- stf_…
  user_id             uuid NULL,
  display_name        text NOT NULL,
  currency            text NOT NULL,
  starts_on           date NOT NULL,
  ends_on             date NULL,
  salary_monthly_minor bigint NOT NULL,
  allowances          jsonb NOT NULL,            -- [{label, monthlyMinor}]
  per_session_minor   bigint NOT NULL,
  per_match_minor     bigint NULL,
  assistant_rate_bps  integer NOT NULL,
  commission_bps      integer NOT NULL,
  bank                jsonb NULL,                -- BankDetails (PII)
  wps_person_id       text NULL,                 -- MOL personal number (PII)
  active              boolean NOT NULL,
  updated_at          timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS pay_profiles_tenant_idx ON pay_profiles (tenant_id);
CREATE INDEX IF NOT EXISTS pay_profiles_scope_path_gist ON pay_profiles USING GIST (scope_path);
ALTER TABLE pay_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE pay_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY pay_profiles_tenant_isolation ON pay_profiles
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pay_profiles_migration_bypass ON pay_profiles
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE pay_runs (
  id           uuid PRIMARY KEY,                 -- prn_…
  tenant_id    uuid NOT NULL,
  number       text NOT NULL,
  period_start date NOT NULL,
  period_end   date NOT NULL,
  currency     text NOT NULL,
  status       text NOT NULL,                    -- draft | approved | exported | paid
  payslips     jsonb NOT NULL,                   -- Payslip[] (computed; no bank data)
  adjustments  jsonb NOT NULL,                   -- PayAdjustment[]
  prepared_by  uuid NOT NULL,
  prepared_at  timestamptz NOT NULL,
  approved_by  uuid NULL,
  approved_at  timestamptz NULL,
  exported_by  uuid NULL,
  exported_at  timestamptz NULL,
  paid_by      uuid NULL,
  paid_at      timestamptz NULL,
  CONSTRAINT pay_runs_number_key UNIQUE (tenant_id, number)
);
CREATE INDEX IF NOT EXISTS pay_runs_tenant_idx ON pay_runs (tenant_id);
ALTER TABLE pay_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE pay_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY pay_runs_tenant_isolation ON pay_runs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pay_runs_migration_bypass ON pay_runs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Read model of attendance registers (attendance-submitted): a submitted / confirmed register
-- is evidence a session was delivered, for per-session pay.
CREATE TABLE registers (
  tenant_id  uuid NOT NULL,
  event_id   uuid NOT NULL,
  state      text NOT NULL,                      -- submitted | confirmed
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, event_id)
);
CREATE INDEX IF NOT EXISTS registers_tenant_idx ON registers (tenant_id);
ALTER TABLE registers ENABLE ROW LEVEL SECURITY;
ALTER TABLE registers FORCE ROW LEVEL SECURITY;
CREATE POLICY registers_tenant_isolation ON registers
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY registers_migration_bypass ON registers
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
