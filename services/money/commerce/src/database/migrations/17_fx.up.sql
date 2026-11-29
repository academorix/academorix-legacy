-- Rows 2.48 / 2.73, decision D-2: FX for reporting. Card payments take Stripe's balance-transaction
-- rate; cash, transfer, manual payments and open invoices take the ECB daily reference rate.
-- The rate, its source and fetched_at are frozen per movement at transaction time.

-- The ECB daily reference rates (units per 1 EUR), cached once per publication day. Global by
-- design: public reference data, no tenant, no person.
CREATE TABLE fx_rates (
  rate_date  date NOT NULL,                     -- the ECB publication day
  currency   text NOT NULL,
  per_eur    numeric(20, 10) NOT NULL CHECK (per_eur > 0),
  fetched_at timestamptz NOT NULL,
  PRIMARY KEY (rate_date, currency)
);

-- One frozen conversion into the academy's reporting currency per invoice / payment. Append-only:
-- a historic row is never recomputed. subject_key = the invoice id, or the payment's ledger
-- idempotency key.
CREATE TABLE fx_conversions (
  id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id              uuid NOT NULL,
  subject                text NOT NULL CHECK (subject IN ('invoice', 'payment')),
  subject_key            text NOT NULL,
  invoice_id             uuid NOT NULL,
  from_currency          text NOT NULL,
  to_currency            text NOT NULL,
  amount_minor           bigint NOT NULL,
  reporting_amount_minor bigint NOT NULL,
  rate                   numeric(24, 12) NOT NULL CHECK (rate > 0),
  source                 text NOT NULL CHECK (source IN ('identity', 'stripe', 'ecb')),
  rate_date              date NOT NULL,
  fetched_at             timestamptz NOT NULL,
  created_at             timestamptz NOT NULL,
  CONSTRAINT fx_conversions_subject UNIQUE (tenant_id, subject, subject_key)
);
CREATE INDEX fx_conversions_invoice_idx ON fx_conversions (tenant_id, invoice_id);
CREATE INDEX IF NOT EXISTS fx_conversions_tenant_idx ON fx_conversions (tenant_id);
ALTER TABLE fx_conversions ENABLE ROW LEVEL SECURITY;
ALTER TABLE fx_conversions FORCE ROW LEVEL SECURITY;
CREATE POLICY fx_conversions_tenant_isolation ON fx_conversions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY fx_conversions_migration_bypass ON fx_conversions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE OR REPLACE FUNCTION fx_conversions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'fx_conversions is append-only (a frozen rate is never edited)'; END $$;
CREATE TRIGGER fx_conversions_no_update BEFORE UPDATE OR DELETE ON fx_conversions FOR EACH ROW EXECUTE FUNCTION fx_conversions_append_only();
