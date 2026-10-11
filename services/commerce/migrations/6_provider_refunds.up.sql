-- Refunds made in the Stripe dashboard (or async) reach the ledger through the webhook: no user
-- of ours requested them (requested_by = 'provider'), and a card refund Stripe could not return
-- ends 'failed' (its ledger posting reversed). The provider ref is unique so a refund records once.
ALTER TABLE refunds ALTER COLUMN requested_by_user_id DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS refunds_provider_ref_uq ON refunds (tenant_id, provider_ref)
  WHERE provider_ref IS NOT NULL;
