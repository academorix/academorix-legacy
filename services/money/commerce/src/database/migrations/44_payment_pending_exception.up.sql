-- Billing day 1, review round (S2): an online pay-as-you-go booking still waiting for its payment
-- when the register marks the athlete consumes, forfeits and charges nothing; it goes to the
-- exceptions queue as `payment_pending` (key `payment_pending:<booking>`, one per booking) for staff
-- to take the payment at the desk (or not) and keep the result. Migration 43 stays as applied.
--
-- Tenant isolation unchanged: entitlement_exceptions keeps RLS ENABLE + FORCE and its policies.

ALTER TABLE entitlement_exceptions DROP CONSTRAINT IF EXISTS entitlement_exceptions_kind_check;
ALTER TABLE entitlement_exceptions ADD CONSTRAINT entitlement_exceptions_kind_check
  CHECK (kind IN ('attendance_conflict', 'unresolved_reservation', 'payg_held', 'pack_reversed',
                  'payment_pending'));
