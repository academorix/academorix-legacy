-- scheduling: private-session policy (blueprint §13.4, row 2.51).
-- `status` gains `no_show` (set by the coach / desk after the start); a payer's cancel after
-- the academy's cutoff (`privateSessions.cancelHoursBefore`) is a late cancel: the reason is
-- recorded and commerce keeps the order. No new table; RLS on private_bookings is unchanged.

ALTER TABLE private_bookings
  ADD COLUMN late_cancel boolean NOT NULL DEFAULT false,
  ADD COLUMN no_show_by uuid NULL;                    -- usr_… who marked the no-show

COMMENT ON COLUMN private_bookings.status IS 'booked | cancelled | no_show (completed is derived from ends_at)';
