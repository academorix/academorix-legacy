-- Pilot billing (BE-1, 2026-09-30). Additive only.

-- Memberships carry their plan and the desk / payer state the console and the family app show:
-- cancel at period end, when it was paused, and a plan change waiting for the next period.
ALTER TABLE memberships ADD COLUMN plan_id uuid NULL;                 -- pln_… (null: created before this migration)
ALTER TABLE memberships ADD COLUMN cancel_at_period_end boolean NOT NULL DEFAULT false;
ALTER TABLE memberships ALTER COLUMN cancel_at_period_end DROP DEFAULT;
ALTER TABLE memberships ADD COLUMN paused_at timestamptz NULL;
ALTER TABLE memberships ADD COLUMN pending_plan_id uuid NULL;         -- takes over at the next period

-- Invoice lifecycle facts (amounts stay derived from the ledger): why / when it was voided,
-- the last reminder sent (a second reminder the same day is a no-op), the payer-facing note.
ALTER TABLE invoices ADD COLUMN voided_at timestamptz NULL;
ALTER TABLE invoices ADD COLUMN void_reason text NULL;
ALTER TABLE invoices ADD COLUMN reminded_at timestamptz NULL;
ALTER TABLE invoices ADD COLUMN notes text NULL;

-- The payer's Stripe Customer (test mode until Connect): a SetupIntent saves a card to it and
-- off-session PaymentIntents charge it. Ids only — never card data.
CREATE TABLE stripe_customers (
  tenant_id    uuid NOT NULL,
  user_id      uuid NOT NULL,                    -- the payer (usr_…)
  customer_ref text NOT NULL,                    -- cus_…
  created_at   timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id)
);
ALTER TABLE stripe_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE stripe_customers FORCE ROW LEVEL SECURITY;
CREATE POLICY stripe_customers_tenant_isolation ON stripe_customers
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY stripe_customers_migration_bypass ON stripe_customers
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
