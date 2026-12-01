-- Mileage claims (ACA-1507, flag `finance.mileageClaims`, behind the `expenses` module): the journey
-- behind a reimbursement claimed from the staff app. One row per mileage expense (the expense holds
-- the money: total in integer minor units, worked out by the server from the distance and the
-- academy's rate a km at the moment of the claim, kept here as `rate_per_km_minor`). The places are
-- two names (an academy venue's id when one was picked); the distance is one way in whole metres,
-- never a tracked route: no coordinate is ever stored. Tenant-owned: RLS ENABLE + FORCE with the
-- tenant policy and the migration bypass. Deleted with its expense.
CREATE TABLE expense_mileage (
  expense_id         uuid PRIMARY KEY REFERENCES expenses (id) ON DELETE CASCADE,  -- exp_…
  tenant_id          uuid NOT NULL,
  from_label         text NOT NULL,
  to_label           text NOT NULL,
  from_venue_id      uuid NULL,                  -- res_…, when an academy venue was picked
  to_venue_id        uuid NULL,
  distance_m         integer NOT NULL,           -- one way
  return_trip        boolean NOT NULL,
  rate_per_km_minor  integer NOT NULL,
  amount_minor       bigint NOT NULL,
  created_at         timestamptz NOT NULL,
  CONSTRAINT expense_mileage_labels CHECK (
    char_length(from_label) BETWEEN 1 AND 120 AND char_length(to_label) BETWEEN 1 AND 120
  ),
  CONSTRAINT expense_mileage_distance CHECK (distance_m BETWEEN 100 AND 2000000),
  CONSTRAINT expense_mileage_rate CHECK (rate_per_km_minor BETWEEN 1 AND 100000),
  CONSTRAINT expense_mileage_amount CHECK (amount_minor > 0)
);
CREATE INDEX IF NOT EXISTS expense_mileage_tenant_idx ON expense_mileage (tenant_id);
ALTER TABLE expense_mileage ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_mileage FORCE ROW LEVEL SECURITY;
CREATE POLICY expense_mileage_tenant_isolation ON expense_mileage
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY expense_mileage_migration_bypass ON expense_mileage
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
