-- Stripe Connect onboarding skeleton (BE-1, 2026-09-30). Additive only.

-- The academy's connected account (one per tenant). Flags mirror Stripe's Account object and are
-- refreshed from it (status call or the signed `account.updated` webhook) — ids and flags only.
CREATE TABLE connect_accounts (
  tenant_id         uuid PRIMARY KEY,
  account_ref       text NOT NULL,               -- acct_…
  country           text NOT NULL,               -- ISO 3166 alpha-2 of the academy
  charges_enabled   boolean NOT NULL,
  payouts_enabled   boolean NOT NULL,
  details_submitted boolean NOT NULL,
  currently_due     text[] NOT NULL,             -- Stripe requirement keys still missing (no values)
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL
);
ALTER TABLE connect_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE connect_accounts FORCE ROW LEVEL SECURITY;
CREATE POLICY connect_accounts_tenant_isolation ON connect_accounts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY connect_accounts_migration_bypass ON connect_accounts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
