-- Spec 058 E.35: promotions and the sibling rule on pay-as-you-go sessions, priced once at the
-- booking's quote → reserve and locked on its funding; a later change to the rule or the code
-- never re-prices a booking. Ids and amounts only.
--
-- RLS: discounts, discount_redemptions and booking_fundings keep ENABLE + FORCE and their tenant
-- policies; columns only.

-- A promotion's session scope (an @academorix/domain Eligibility: kinds, programmes, weekdays …;
-- {} = any session) and whether it stacks on the sibling discount (else the larger one applies).
ALTER TABLE discounts ADD COLUMN session_eligibility jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE discounts ADD COLUMN stacks_with_sibling boolean NOT NULL DEFAULT true;

-- A code redeemed on a booking (not an order): one redemption per booking.
ALTER TABLE discount_redemptions ADD COLUMN booking_id uuid NULL;
ALTER TABLE discount_redemptions DROP CONSTRAINT discount_redemptions_one_source;
ALTER TABLE discount_redemptions ADD CONSTRAINT discount_redemptions_one_source
  CHECK (num_nonnulls(order_id, membership_id, payment_plan_id, booking_id) = 1);
CREATE UNIQUE INDEX discount_redemptions_booking_idx ON discount_redemptions (tenant_id, discount_id, booking_id)
  WHERE booking_id IS NOT NULL;

-- The PAYG price locked on the funding: list − sibling − promotion = amount_minor.
ALTER TABLE booking_fundings ADD COLUMN list_minor bigint NULL CHECK (list_minor IS NULL OR list_minor >= 0);
ALTER TABLE booking_fundings ADD COLUMN sibling_minor bigint NOT NULL DEFAULT 0 CHECK (sibling_minor >= 0);
ALTER TABLE booking_fundings ADD COLUMN promotion_id uuid NULL;
ALTER TABLE booking_fundings ADD COLUMN promotion_minor bigint NOT NULL DEFAULT 0 CHECK (promotion_minor >= 0);
