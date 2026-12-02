-- payroll (ACA-2800): pay profiles, pay runs and the write infrastructure they need, carved out of
-- services/pay/finance into its own database.
--
-- A forward copy of finance's tables as finance migrations 1 and 6 made them (same columns, same
-- constraints, same ids), so a row copied from finance keeps its id and a ledger posting keeps
-- pointing at the pay run it belongs to. Each service has its own database, so no SQL here can
-- copy finance's rows: the copy runs at run time, once per academy, on its first call with
-- `carve.payroll.enabled` on (see `functions/copy.function.ts`). Finance's tables stay untouched.
--
-- Bank details (`pay_profiles.bank`) and the MOL personal number (`wps_person_id`) are PII: reads
-- mask them; the full values leave only inside a bank / WPS export (payroll.export, audited).
-- Tenant isolation: RLS ENABLE + FORCE on every tenant-owned table; `known_tenants` is global by
-- design (ids only, for the delivery cron).

CREATE EXTENSION IF NOT EXISTS ltree;

CREATE TABLE known_tenants (
  tenant_id     uuid PRIMARY KEY,
  root_path     ltree NULL,
  first_seen_at timestamptz NOT NULL
);

CREATE TABLE payroll_idempotency (
  tenant_id    uuid NOT NULL,
  op           text NOT NULL,
  key          text NOT NULL,
  request_hash text NOT NULL,
  response     jsonb NOT NULL,
  created_at   timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, op, key)
);
CREATE INDEX IF NOT EXISTS payroll_idempotency_tenant_idx ON payroll_idempotency (tenant_id);
ALTER TABLE payroll_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_idempotency FORCE ROW LEVEL SECURITY;
CREATE POLICY payroll_idempotency_tenant_isolation ON payroll_idempotency
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY payroll_idempotency_migration_bypass ON payroll_idempotency
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- audit.recorded messages staged in the write's transaction, published after commit (the
-- workflows library's outbox, `outboxTableSql()`).
CREATE TABLE event_outbox (
  id           uuid PRIMARY KEY,
  seq          bigint GENERATED ALWAYS AS IDENTITY,
  tenant_id    uuid NOT NULL,
  topic        text NOT NULL,
  payload      jsonb NOT NULL,
  created_at   timestamptz NOT NULL,
  published_at timestamptz NULL
);
CREATE INDEX event_outbox_pending_idx ON event_outbox (tenant_id, seq) WHERE published_at IS NULL;
CREATE INDEX IF NOT EXISTS event_outbox_tenant_idx ON event_outbox (tenant_id);
ALTER TABLE event_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY event_outbox_tenant_isolation ON event_outbox
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY event_outbox_migration_bypass ON event_outbox
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Postings for the commerce ledger (payroll accrued / paid), staged with the record change and
-- delivered idempotently (commerce dedupes on `key`) after commit; a cron retries anything pending.
CREATE TABLE ledger_postings (
  tenant_id   uuid NOT NULL,
  key         text NOT NULL,                     -- payroll_accrued:prn_…:<branch> / payroll_paid:prn_…:<branch>
  kind        text NOT NULL,
  memo        text NOT NULL,
  entries     jsonb NOT NULL,                    -- [{account, amountMinor, currency}] (balanced)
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

-- Pay profiles. `bank` (IBAN, account name) and `wps_person_id` are PII (see the header).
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

-- One bookkeeping row per academy once its pay profiles and runs were copied from finance
-- (ACA-2800). Absent = not copied yet: the first call with the carve flag on copies.
CREATE TABLE payroll_copies (
  tenant_id    uuid PRIMARY KEY,
  pay_profiles integer NOT NULL,
  pay_runs     integer NOT NULL,
  copied_at    timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE payroll_copies ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_copies FORCE ROW LEVEL SECURITY;
CREATE POLICY payroll_copies_tenant_isolation ON payroll_copies
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY payroll_copies_migration_bypass ON payroll_copies
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
