-- School billing accounts (ACA-783, P33 / R1-67 "Schools that pay", slice 1: data model + admin).
-- A school (or, later, a company or a sponsor) that pays for several children: a billing ACCOUNT,
-- the athletes attached to it with a split rule, and PURCHASE ORDERS under it. Invoices are not
-- touched here; school invoices and split charges are migration 52.
--
-- Tenant-wide like `products` (no scope column): finance staff manage them academy-wide.
-- Personal data: `contact_name` / `contact_email` are a bare person at the school, not a user.
-- Money: integer minor units only. All three tables: RLS ENABLE + FORCE, tenant isolation +
-- migration bypass (as `products`).
--
-- Numbered 51: 47 to 50 are taken on the train (shop collections, job inputs, membership freezes,
-- guest invoice contacts).

CREATE TABLE billing_accounts (
  id            uuid PRIMARY KEY,                -- bac_…
  tenant_id     uuid NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('school')),  -- a closed list: 'company' is a migration
  legal_name    text NOT NULL CHECK (length(btrim(legal_name)) > 0),
  tax_number    text NULL,
  contact_name  text NULL,                       -- PII: a person at the school, not a user
  contact_email text NULL,                       -- PII
  terms_days    integer NOT NULL DEFAULT 30 CHECK (terms_days BETWEEN 0 AND 120),
  currency      text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  version       integer NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL,
  updated_at    timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS billing_accounts_tenant_idx ON billing_accounts (tenant_id);
ALTER TABLE billing_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_accounts FORCE ROW LEVEL SECURITY;
CREATE POLICY billing_accounts_tenant_isolation ON billing_accounts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY billing_accounts_migration_bypass ON billing_accounts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- An athlete on an account with the school's share: a whole percent (1..100) of the athlete's
-- invoice, or a fixed amount in minor units. `athlete_id` is people's athlete (no foreign key
-- across services; the API checks it exists in the academy). The percent shares valid on the same
-- day add up to at most 100 across an athlete's accounts: enforced in code, in the same
-- transaction as the write.
CREATE TABLE billing_account_athletes (
  tenant_id   uuid NOT NULL,
  account_id  uuid NOT NULL REFERENCES billing_accounts (id) ON DELETE CASCADE,
  athlete_id  uuid NOT NULL,
  split_kind  text NOT NULL CHECK (split_kind IN ('percent', 'fixed_minor')),
  split_value integer NOT NULL CHECK (split_value > 0),
  valid_from  date NOT NULL,
  valid_to    date NULL,
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (account_id, athlete_id, valid_from),
  CONSTRAINT billing_account_athletes_percent_range
    CHECK (split_kind <> 'percent' OR split_value <= 100),
  CONSTRAINT billing_account_athletes_window CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE INDEX IF NOT EXISTS billing_account_athletes_tenant_idx ON billing_account_athletes (tenant_id);
CREATE INDEX IF NOT EXISTS billing_account_athletes_athlete_idx
  ON billing_account_athletes (tenant_id, athlete_id);
ALTER TABLE billing_account_athletes ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_account_athletes FORCE ROW LEVEL SECURITY;
CREATE POLICY billing_account_athletes_tenant_isolation ON billing_account_athletes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY billing_account_athletes_migration_bypass ON billing_account_athletes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- A purchase order under an account. `cap_minor` is a hard cap: a school invoice that would draw
-- past it is refused (migration 52, `api-school-invoices.ts`). The amount drawn is derived from
-- the invoices, never stored here.
CREATE TABLE purchase_orders (
  id          uuid PRIMARY KEY,                  -- bpo_…
  tenant_id   uuid NOT NULL,
  account_id  uuid NOT NULL REFERENCES billing_accounts (id) ON DELETE CASCADE,
  number      text NOT NULL CHECK (length(btrim(number)) > 0),
  cap_minor   bigint NULL CHECK (cap_minor IS NULL OR cap_minor >= 0),
  valid_from  date NOT NULL,
  valid_to    date NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  version     integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL,
  CONSTRAINT purchase_orders_number_unique UNIQUE (account_id, number),
  CONSTRAINT purchase_orders_window CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE INDEX IF NOT EXISTS purchase_orders_tenant_idx ON purchase_orders (tenant_id);
ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY purchase_orders_tenant_isolation ON purchase_orders
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY purchase_orders_migration_bypass ON purchase_orders
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
