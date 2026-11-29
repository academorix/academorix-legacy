-- L13 confirming read: when the academy's last subscription checkout was opened. A Stripe Checkout
-- session lives 24 hours and keeps the price it was created with, so an operator may change the
-- founding offer only when no subscription exists and no checkout was opened in the last 24 hours.
-- A time only; no personal data.
ALTER TABLE tenant_subscriptions ADD COLUMN checkout_opened_at timestamptz NULL;

-- A checkout pinned before this column existed: treat its last update as the opening time.
UPDATE tenant_subscriptions SET checkout_opened_at = updated_at
 WHERE price_book IS NOT NULL AND subscription_ref IS NULL;
