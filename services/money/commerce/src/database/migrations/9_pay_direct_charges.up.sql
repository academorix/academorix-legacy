-- Academorix Pay on DIRECT charges (owner decision 2026-10-15, ADR 0006). Stripe is not live, so
-- there is no production data to move; existing rows are platform-account (test) rows.
--
--   payment_intents.account_ref   the connected account (`acct_…`) the charge was created ON
--                                 (renamed from destination_ref); null = the platform account
--   stripe_customers.account_ref  a payer's Customer lives on one Stripe account: one row per
--                                 payer × account ('' = the platform account)
--   payment_methods.account_ref   the account the saved card (`pm_…`) is attached to; a card can
--                                 only be charged on that account; null = the platform account
--
-- RLS: all three tables keep ENABLE + FORCE and their tenant policies; columns / keys only.
ALTER TABLE payment_intents RENAME COLUMN destination_ref TO account_ref;

ALTER TABLE stripe_customers ADD COLUMN account_ref text NOT NULL DEFAULT '';
ALTER TABLE stripe_customers DROP CONSTRAINT stripe_customers_pkey;
ALTER TABLE stripe_customers ADD PRIMARY KEY (tenant_id, user_id, account_ref);

ALTER TABLE payment_methods ADD COLUMN account_ref text NULL;
