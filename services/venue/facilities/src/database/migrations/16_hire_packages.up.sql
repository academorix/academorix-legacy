-- facilities: events and parties packages (ACA-1498, LV12), behind the flag facilities.eventPackages (off everywhere),
-- on top of facilities.hireIncome, and the payments money gate (ACA-2235). Off = every endpoint answers not_found and
-- nothing is stored. Threat model: apps/academorix/docs/src/internal/security/threat-model-event-packages-aca-1498.md.
--
-- hire_packages: the academy's catalogue of packaged events and parties: one or more spaces of one branch, a set length,
-- a VAT-included price, the extras included, the most guests, an optional own deposit. Integer minor units, never a
-- float. No personal data (the name is the academy's own word for the offer).
-- hire_package_sales: one row per hire quote made from a package: the package (and the version it was priced on), the
-- guests, the academy's approval (anyone under 18 taking part: a SECOND manager, never the quote's maker), the space held
-- while a pay link is out, the commerce guest invoice behind the link, and the payment. Ids, counts and minor units only:
-- the hirer's contact stays on the quote.
--
-- Numbered 16: development's highest facilities migration is 5; branches in flight hold 6 to 14 and this wave's ACA-1495
-- holds 15 (ACA-2851: above every number that could already be applied on staging or production).
--
-- New tables only.

CREATE TABLE hire_packages (
  id                uuid PRIMARY KEY,                -- fhp_…
  tenant_id         uuid NOT NULL,
  scope_id          uuid NOT NULL,                   -- the branch of its spaces (a package's spaces sit in one branch)
  scope_path        ltree NOT NULL,
  name              text NOT NULL,
  kind              text NOT NULL,                   -- event | party
  duration_minutes  int NOT NULL,                    -- quarter hours, up to a day
  price_minor       int NOT NULL,                    -- the whole package, VAT included, integer minor units
  currency          text NOT NULL,
  max_guests        int NOT NULL,
  deposit_minor     int,                             -- null = the space's own deposit
  space_ids         jsonb NOT NULL,                  -- resource public ids, 1 to 20
  included          jsonb NOT NULL,                  -- [{extraId, count}], at most 20
  active            boolean NOT NULL,
  version           int NOT NULL,                    -- optimistic lock; a quote records the version it was priced on
  created_by        uuid NOT NULL,
  updated_by        uuid NOT NULL,
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  CONSTRAINT hire_packages_kind_check CHECK (kind IN ('event', 'party')),
  CONSTRAINT hire_packages_name_check CHECK (char_length(name) BETWEEN 1 AND 80),
  CONSTRAINT hire_packages_duration_check CHECK (
    duration_minutes BETWEEN 15 AND 1440 AND duration_minutes % 15 = 0
  ),
  CONSTRAINT hire_packages_price_check CHECK (price_minor BETWEEN 0 AND 1000000000),
  CONSTRAINT hire_packages_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT hire_packages_guests_check CHECK (max_guests BETWEEN 1 AND 10000),
  CONSTRAINT hire_packages_deposit_check CHECK (
    deposit_minor IS NULL OR deposit_minor BETWEEN 0 AND 1000000000
  ),
  CONSTRAINT hire_packages_space_ids_check CHECK (
    jsonb_typeof(space_ids) = 'array' AND jsonb_array_length(space_ids) BETWEEN 1 AND 20
  ),
  CONSTRAINT hire_packages_included_check CHECK (
    jsonb_typeof(included) = 'array' AND jsonb_array_length(included) <= 20
  ),
  CONSTRAINT hire_packages_version_check CHECK (version >= 1)
);

CREATE TABLE hire_package_sales (
  quote_id          uuid PRIMARY KEY,                -- fhq_… (the hire quote this sale is)
  tenant_id         uuid NOT NULL,
  scope_id          uuid NOT NULL,                   -- the quote's
  scope_path        ltree NOT NULL,
  package_id        uuid NOT NULL,                   -- fhp_…
  package_version   int NOT NULL,                    -- the package version the quote was priced on
  guests            int NOT NULL,
  state             text NOT NULL,                   -- quoted | awaiting_payment | paid | withdrawn
  quote_created_by  uuid NOT NULL,                   -- the quote's maker: never its approver
  approved_by       uuid,                            -- a second manager (anyone under 18 takes part)
  approved_at       timestamptz,
  booking_id        uuid,                            -- fbk_… the space held for the pay link, confirmed once paid
  invoice_id        uuid,                            -- commerce inv_… (the guest invoice behind the pay link)
  link_count        int NOT NULL,                    -- pay links minted for that one invoice
  link_issued_at    timestamptz,
  paid_at           timestamptz,
  paid_minor        int,                             -- what came in, integer minor units (the quote's dueNowMinor)
  version           int NOT NULL,                    -- optimistic lock
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  CONSTRAINT hire_package_sales_state_check CHECK (
    state IN ('quoted', 'awaiting_payment', 'paid', 'withdrawn')
  ),
  CONSTRAINT hire_package_sales_guests_check CHECK (guests BETWEEN 1 AND 10000),
  CONSTRAINT hire_package_sales_package_version_check CHECK (package_version >= 1),
  -- the second-person rule, repeated by the database: nobody approves a quote they made
  CONSTRAINT hire_package_sales_second_person_check CHECK (
    approved_by IS NULL OR approved_by <> quote_created_by
  ),
  CONSTRAINT hire_package_sales_approval_pair_check CHECK ((approved_by IS NULL) = (approved_at IS NULL)),
  CONSTRAINT hire_package_sales_link_check CHECK (
    state NOT IN ('awaiting_payment', 'paid')
    OR (booking_id IS NOT NULL AND invoice_id IS NOT NULL AND link_issued_at IS NOT NULL)
  ),
  CONSTRAINT hire_package_sales_paid_check CHECK (
    (state = 'paid') = (paid_at IS NOT NULL AND paid_minor IS NOT NULL)
  ),
  CONSTRAINT hire_package_sales_link_count_check CHECK (link_count BETWEEN 0 AND 1000),
  CONSTRAINT hire_package_sales_paid_minor_check CHECK (paid_minor IS NULL OR paid_minor >= 0),
  CONSTRAINT hire_package_sales_version_check CHECK (version >= 1)
);

-- one sale per held booking: a booking is never the hold of two quotes
CREATE UNIQUE INDEX hire_package_sales_booking_unique ON hire_package_sales (tenant_id, booking_id)
  WHERE booking_id IS NOT NULL;
CREATE INDEX hire_package_sales_package_idx ON hire_package_sales (tenant_id, package_id);

-- hire_packages: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS hire_packages_tenant_idx ON hire_packages (tenant_id);
CREATE INDEX IF NOT EXISTS hire_packages_scope_path_gist ON hire_packages USING GIST (scope_path);
ALTER TABLE hire_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE hire_packages FORCE ROW LEVEL SECURITY;
CREATE POLICY hire_packages_tenant_isolation ON hire_packages
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY hire_packages_migration_bypass ON hire_packages
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- hire_package_sales: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS hire_package_sales_tenant_idx ON hire_package_sales (tenant_id);
CREATE INDEX IF NOT EXISTS hire_package_sales_scope_path_gist ON hire_package_sales USING GIST (scope_path);
ALTER TABLE hire_package_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE hire_package_sales FORCE ROW LEVEL SECURITY;
CREATE POLICY hire_package_sales_tenant_isolation ON hire_package_sales
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY hire_package_sales_migration_bypass ON hire_package_sales
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
