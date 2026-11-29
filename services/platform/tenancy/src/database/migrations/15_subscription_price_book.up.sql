-- Row 20.17: regional price books. The quote a subscription was priced on is pinned here
-- (grandfathering): book (high | low), its version, the currency, and the billing country it
-- was bound to (the academy's sign-up country, never the visitor's IP). Null = not quoted yet.
-- RLS: tenant_subscriptions keeps ENABLE + FORCE and its tenant policy; columns only.
ALTER TABLE tenant_subscriptions
  ADD COLUMN billing_country    text NULL,
  ADD COLUMN price_book         text NULL,
  ADD COLUMN price_book_version integer NULL,
  ADD COLUMN currency           text NULL;
