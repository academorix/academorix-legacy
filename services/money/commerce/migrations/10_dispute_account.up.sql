-- Disputes answered from Academorix (REMAINING-TASKS 2.2, ADR 0011). A dispute lives on the Stripe
-- account its charge was made on (direct charges, ADR 0006): evidence, file uploads and "accept"
-- all go to that account, so the row keeps it.
--
--   disputes.account_ref   the connected account (`acct_…`) of the disputed charge, from the
--                          verified Connect event; null = the platform account (test mode only)
--
-- Rows opened before this column existed take it from the succeeded PaymentIntent of their
-- invoice (Stripe was not live, so these are test rows). RLS: `disputes` keeps ENABLE + FORCE and
-- its tenant policy; the backfill runs under the migration bypass policy.
ALTER TABLE disputes ADD COLUMN IF NOT EXISTS account_ref text NULL;

SELECT set_config('app.bypass_rls', 'on', true);
UPDATE disputes d
   SET account_ref = (
     SELECT pi.account_ref FROM payment_intents pi
      WHERE pi.tenant_id = d.tenant_id AND pi.invoice_id = d.invoice_id
        AND pi.status = 'succeeded' AND pi.account_ref IS NOT NULL
      ORDER BY pi.created_at DESC LIMIT 1)
 WHERE d.account_ref IS NULL AND d.invoice_id IS NOT NULL;
SELECT set_config('app.bypass_rls', 'off', true);
