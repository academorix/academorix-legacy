-- facilities: venue income, slice 3 (wave 6; docs/plans/venue-income-backend-2026-11-17.md), behind the flag
-- facilities.hireIncome (off everywhere: every endpoint answers not_found and nothing is stored).
--
-- hire_quotes: a quote for a hire (a space, a window, extras), a sponsorship, a group deal or another one-off. One
-- document; QT-<year>-NNNN per academy and year. Lines, VAT and totals are integer minor units, never a float. The
-- hirer's name, organisation, email and phone are personal data (an adult's contact details): shown to
-- facilities.manage staff only, kept with the quote, erased with the academy; never in audit values.
-- hire_quote_counters: the last number given per academy and year, bumped in the same transaction as the quote insert,
-- so two quotes never share a number.
--
-- New tables only. A quote that replaces another points back through replaced_by (the old one is `replaced`).

CREATE TABLE hire_quotes (
  id                  uuid PRIMARY KEY,                -- fhq_…
  tenant_id           uuid NOT NULL,
  scope_id            uuid NOT NULL,                   -- the space's branch node (a quote without a space: the shallowest branch)
  scope_path          ltree NOT NULL,
  number              text NOT NULL,                   -- QT-2026-0047
  year                int NOT NULL,
  kind                text NOT NULL,                   -- hire | sponsorship | group_deal | other
  status              text NOT NULL,                   -- draft | sent | viewed | accepted | declined | expired | replaced
  space_id            uuid,                            -- the hired space (res_…); null for a sponsorship
  starts_at           timestamptz,
  ends_at             timestamptz,
  lines               jsonb NOT NULL,                  -- [{key, quantity, unitMinor, amountMinor, name?}]
  vat_mode            text NOT NULL,                   -- included (a hire) | added (a sponsorship, a group deal, other)
  vat_rate_bps        int NOT NULL,
  deposit_minor       int NOT NULL,                    -- refundable, outside the VAT base; 0 = none
  pay_to_confirm_bps  int NOT NULL,                    -- the share of the total paid to confirm
  totals              jsonb NOT NULL,                  -- the pure quoteTotals() figures
  currency            text NOT NULL,
  valid_until         timestamptz NOT NULL,
  hirer_name          text NOT NULL,                   -- personal data
  hirer_organisation  text,                            -- personal data
  hirer_email         text NOT NULL,                   -- personal data
  hirer_phone         text,                            -- personal data
  minors_take_part    boolean NOT NULL,                -- true: the request goes to the academy for approval, no deposit
  replaced_by         uuid,                            -- the quote that replaced this one
  version             int NOT NULL,                    -- optimistic lock
  created_by          uuid NOT NULL,
  updated_by          uuid NOT NULL,
  created_at          timestamptz NOT NULL,
  updated_at          timestamptz NOT NULL,
  CONSTRAINT hire_quotes_number_unique UNIQUE (tenant_id, number),
  CONSTRAINT hire_quotes_kind_check CHECK (kind IN ('hire', 'sponsorship', 'group_deal', 'other')),
  CONSTRAINT hire_quotes_status_check CHECK (
    status IN ('draft', 'sent', 'viewed', 'accepted', 'declined', 'expired', 'replaced')
  ),
  CONSTRAINT hire_quotes_vat_mode_check CHECK (vat_mode IN ('included', 'added')),
  CONSTRAINT hire_quotes_year_check CHECK (year BETWEEN 2000 AND 9999),
  CONSTRAINT hire_quotes_vat_rate_check CHECK (vat_rate_bps BETWEEN 0 AND 2500),
  CONSTRAINT hire_quotes_deposit_check CHECK (deposit_minor BETWEEN 0 AND 1000000000),
  CONSTRAINT hire_quotes_pay_to_confirm_check CHECK (pay_to_confirm_bps BETWEEN 0 AND 10000),
  CONSTRAINT hire_quotes_lines_check CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) BETWEEN 1 AND 50),
  CONSTRAINT hire_quotes_number_check CHECK (char_length(number) BETWEEN 8 AND 32),
  CONSTRAINT hire_quotes_hirer_check CHECK (
    char_length(hirer_name) BETWEEN 1 AND 120
    AND char_length(hirer_email) BETWEEN 3 AND 254
    AND (hirer_organisation IS NULL OR char_length(hirer_organisation) BETWEEN 1 AND 120)
    AND (hirer_phone IS NULL OR char_length(hirer_phone) BETWEEN 5 AND 30)
  ),
  CONSTRAINT hire_quotes_totals_check CHECK (jsonb_typeof(totals) = 'object'),
  CONSTRAINT hire_quotes_window_check CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at),
  CONSTRAINT hire_quotes_version_check CHECK (version >= 1)
);

CREATE TABLE hire_quote_counters (
  tenant_id uuid NOT NULL,
  year      int NOT NULL,
  last      int NOT NULL,                              -- the last number given in that year
  PRIMARY KEY (tenant_id, year),
  CONSTRAINT hire_quote_counters_last_check CHECK (last BETWEEN 1 AND 99999999)
);

-- hire_quotes: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS hire_quotes_tenant_idx ON hire_quotes (tenant_id);
CREATE INDEX IF NOT EXISTS hire_quotes_scope_path_gist ON hire_quotes USING GIST (scope_path);
CREATE INDEX IF NOT EXISTS hire_quotes_listing_idx ON hire_quotes (tenant_id, created_at DESC);
ALTER TABLE hire_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE hire_quotes FORCE ROW LEVEL SECURITY;
CREATE POLICY hire_quotes_tenant_isolation ON hire_quotes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY hire_quotes_migration_bypass ON hire_quotes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- hire_quote_counters: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS hire_quote_counters_tenant_idx ON hire_quote_counters (tenant_id);
ALTER TABLE hire_quote_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE hire_quote_counters FORCE ROW LEVEL SECURITY;
CREATE POLICY hire_quote_counters_tenant_isolation ON hire_quote_counters
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY hire_quote_counters_migration_bypass ON hire_quote_counters
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
