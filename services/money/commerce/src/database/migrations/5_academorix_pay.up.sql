-- Academorix Pay (decision D6): card payments are Stripe Connect destination charges on the
-- academy's connected account with Academorix's `application_fee_amount`. Additive only.
--
--   destination_ref        the connected account (`acct_…`) the charge landed on; null = the
--                          platform account (before Connect is active, or no connected account)
--   application_fee_minor  the fee Academorix kept (0 on the platform account); posted to the
--                          ledger as `platform_fee` when the payment succeeds
--
-- The merchant wallet is the ledger's `cash` account (a SUM over ledger_entries, never a column).
-- RLS: payment_intents keeps ENABLE + FORCE and its policies from 1_commerce; columns only.
ALTER TABLE payment_intents ADD COLUMN destination_ref text NULL;
ALTER TABLE payment_intents ADD COLUMN application_fee_minor bigint NOT NULL DEFAULT 0
  CHECK (application_fee_minor >= 0);
