-- Integration wiring (agent-wiring, 2026-09-29). Additive only.

-- The synthetic walk-in payer per academy (front-desk day passes): a `usr_…` id that is not an
-- identity user. Orders / invoices accept it without a lookup; dunning skips it; it is shown as
-- "Walk-in customer".
CREATE TABLE walk_in_payers (
  tenant_id  uuid PRIMARY KEY,
  user_id    uuid NOT NULL,                      -- the synthetic payer (never an identity user)
  label      text NOT NULL,                      -- "Walk-in customer"
  created_at timestamptz NOT NULL
);
ALTER TABLE walk_in_payers ENABLE ROW LEVEL SECURITY;
ALTER TABLE walk_in_payers FORCE ROW LEVEL SECURITY;
CREATE POLICY walk_in_payers_tenant_isolation ON walk_in_payers
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY walk_in_payers_migration_bypass ON walk_in_payers
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
