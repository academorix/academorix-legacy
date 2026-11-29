-- Row 2.48 (decision D-2), backfill: movements written with no frozen conversion (rows from
-- before 17_fx, or a currency the ECB does not publish such as KWD) are converted once, at the
-- rate of the day the money moved: the stored ECB history, else a rate the academy entered.

-- Rates an academy's finance staff entered for a pair the ECB has none for (units of
-- to_currency per 1 from_currency, major units), in effect from rate_date. Append-only: a
-- correction is a newer row; the newest row on or before a day wins. Tenant erasure may delete
-- the erased academy's rows (21_erasure's shape).
CREATE TABLE fx_manual_rates (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id      uuid NOT NULL,
  from_currency  text NOT NULL CHECK (from_currency ~ '^[A-Z]{3}$'),
  to_currency    text NOT NULL CHECK (to_currency ~ '^[A-Z]{3}$'),
  rate           numeric(24, 12) NOT NULL CHECK (rate > 0),
  rate_date      date NOT NULL,
  set_by_user_id uuid NULL,
  created_at     timestamptz NOT NULL,
  CHECK (from_currency <> to_currency)
);
CREATE INDEX fx_manual_rates_pair_idx
  ON fx_manual_rates (tenant_id, from_currency, to_currency, rate_date DESC, id DESC);
ALTER TABLE fx_manual_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE fx_manual_rates FORCE ROW LEVEL SECURITY;
CREATE POLICY fx_manual_rates_tenant_isolation ON fx_manual_rates
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY fx_manual_rates_migration_bypass ON fx_manual_rates
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE OR REPLACE FUNCTION fx_manual_rates_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'fx_manual_rates is append-only (enter a newer rate instead)';
END $$;
CREATE TRIGGER fx_manual_rates_no_update BEFORE UPDATE OR DELETE ON fx_manual_rates
  FOR EACH ROW EXECUTE FUNCTION fx_manual_rates_append_only();

ALTER TABLE fx_conversions DROP CONSTRAINT fx_conversions_source_check;
ALTER TABLE fx_conversions
  ADD CONSTRAINT fx_conversions_source_check CHECK (source IN ('identity', 'stripe', 'ecb', 'manual'));
