-- Billing day 1, second review (should-fix 1): a register mark taken while an online
-- pay-as-you-go booking is still inside its payment hold is not an exception yet. The funding
-- keeps the mark (`pending_*`); the payment applies it as the attendance (a present mark consumes
-- the reservation), and only a hold that ends unpaid raises `payment_pending` for staff. When the
-- payment arrives after a `payment_pending` was raised, the system closes it (`keep`, "paid in
-- the app") — the one resolution besides `withdrawn` with no staff member behind it.
--
-- Tenant isolation unchanged: both tables keep RLS ENABLE + FORCE and their policies.

ALTER TABLE booking_fundings ADD COLUMN IF NOT EXISTS pending_mark text NULL
  CHECK (pending_mark IS NULL OR pending_mark IN ('present', 'late', 'absent', 'excused'));
ALTER TABLE booking_fundings ADD COLUMN IF NOT EXISTS pending_attendance_event_id text NULL;
ALTER TABLE booking_fundings ADD COLUMN IF NOT EXISTS pending_revision integer NULL;

ALTER TABLE entitlement_exceptions DROP CONSTRAINT IF EXISTS entitlement_exceptions_resolved;
ALTER TABLE entitlement_exceptions ADD CONSTRAINT entitlement_exceptions_resolved CHECK (
  (status = 'open' AND resolution IS NULL AND resolved_at IS NULL)
  OR (status = 'resolved' AND resolution IS NOT NULL AND resolved_at IS NOT NULL
      AND (resolved_by IS NOT NULL
           OR resolution = 'withdrawn'
           OR (kind = 'payment_pending' AND resolution = 'keep'))));
