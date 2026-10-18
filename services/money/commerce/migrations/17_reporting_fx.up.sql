-- Multi-currency reporting (row 2.48, decision D-2). Each invoice and refund freezes, at
-- transaction time, its conversion into the academy's reporting currency (commerce settings
-- `currency`): the rate, where it came from and when it was fetched, and the converted amount.
-- Historic rows are never recomputed; invoice PDFs keep the region currency. NULL = no rate was
-- available then (reports list that money apart, in its own currency).

ALTER TABLE invoices
  ADD COLUMN reporting_currency     text NULL,
  ADD COLUMN fx_rate_to_reporting   double precision NULL,   -- reporting major units per 1 invoice major unit
  ADD COLUMN reporting_amount_minor bigint NULL,             -- the total, converted
  ADD COLUMN fx_rate_source         text NULL,               -- identity | ecb
  ADD COLUMN fx_fetched_at          timestamptz NULL;

ALTER TABLE refunds
  ADD COLUMN reporting_currency     text NULL,
  ADD COLUMN fx_rate_to_reporting   double precision NULL,
  ADD COLUMN reporting_amount_minor bigint NULL,
  ADD COLUMN fx_rate_source         text NULL,
  ADD COLUMN fx_fetched_at          timestamptz NULL;

-- ECB daily reference rates, cached once a day by the commerce-fx-ecb cron. GLOBAL by design:
-- public reference data (units per 1 EUR), no tenant, no person.
CREATE TABLE fx_rates (
  source      text NOT NULL,                   -- ecb
  day         date NOT NULL,                   -- the rate's publication day
  per_eur     jsonb NOT NULL,                  -- {"USD": 1.08, …}
  fetched_at  timestamptz NOT NULL,
  PRIMARY KEY (source, day)
);
