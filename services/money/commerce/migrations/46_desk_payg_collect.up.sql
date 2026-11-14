-- Billing day 1, slice 2 (item 7, owner decision D4): the desk books pay as you go for a family
-- with a named payer (or the walk-in payer for a visitor paying on the spot), collected at the desk
-- now (`desk`: invoiced with the booking, paid by cash or a card link) or when the child arrives
-- (`arrival`: invoiced by the register). NULL = a family's own booking, which follows the locked
-- policy's `payg.mode`. Ids and a code only.
--
-- Tenant isolation unchanged: booking_fundings keeps RLS ENABLE + FORCE and its policies.

ALTER TABLE booking_fundings ADD COLUMN IF NOT EXISTS payg_collect text NULL
  CHECK (payg_collect IS NULL OR payg_collect IN ('desk', 'arrival'));
