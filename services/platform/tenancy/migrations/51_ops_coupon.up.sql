-- ACA-2135 (owner scope, 23 Nov 2026): an operator may apply a coupon to one academy from Ops (a
-- reason, the roster's `billing` capability and the second factor; audited). It is a Stripe coupon
-- (`coupon_ref`): `coupon_percent_off` off the Academorix subscription for `coupon_months` months.
-- An academy with a running subscription gets it at once (`coupon_applied_at`); one without (a
-- founding academy that has added no card yet) gets it on its first checkout. Ids and numbers only;
-- no personal data.
ALTER TABLE tenant_subscriptions
  ADD COLUMN coupon_ref text NULL,
  ADD COLUMN coupon_percent_off integer NULL
    CHECK (coupon_percent_off IS NULL OR coupon_percent_off BETWEEN 1 AND 100),
  ADD COLUMN coupon_months integer NULL
    CHECK (coupon_months IS NULL OR coupon_months BETWEEN 1 AND 24),
  ADD COLUMN coupon_applied_at timestamptz NULL;
