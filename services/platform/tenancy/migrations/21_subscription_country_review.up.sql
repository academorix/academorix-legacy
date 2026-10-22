-- Row 20.17 (owner decision 2026-10-18): a card, billing-address or VAT country that maps to a
-- MORE expensive price book than the pinned one moves the subscription to that book and raises
-- this flag for ops. `price_book` keeps what is charged; `billing_country` stays the sign-up
-- country (only an operator changes it). Columns only: tenant_subscriptions keeps ENABLE + FORCE
-- RLS and its tenant policy.
ALTER TABLE tenant_subscriptions
  ADD COLUMN review_flag       text NULL CHECK (review_flag IN ('country_mismatch')),
  ADD COLUMN review_note       text NULL,
  ADD COLUMN review_flagged_at timestamptz NULL;
