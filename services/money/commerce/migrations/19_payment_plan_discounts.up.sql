-- Row 12.17: a discount can target `payment_plan` — the promo code staff enter when splitting an
-- open invoice into instalments. Its redemption records the plan instead of an order or a
-- membership. Exactly one of the three is set.
--
-- RLS: discount_redemptions keeps ENABLE + FORCE and its tenant policies; columns only.
ALTER TABLE discount_redemptions ADD COLUMN payment_plan_id uuid NULL;
ALTER TABLE discount_redemptions DROP CONSTRAINT discount_redemptions_one_source;
ALTER TABLE discount_redemptions ADD CONSTRAINT discount_redemptions_one_source
  CHECK (num_nonnulls(order_id, membership_id, payment_plan_id) = 1);
