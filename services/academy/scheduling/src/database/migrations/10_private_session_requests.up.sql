-- scheduling: family requests for a private session (row 4.36).
-- A guardian or adult athlete asks for a coach with up to three preferred start times
-- (`status = requested`, starts_at = the earliest preferred slot). Staff propose one of them
-- (`proposed`, priced from the coach's rate; no order yet); the family accepts it, which books
-- it (`booked`) and only then places the commerce orders. No new table; RLS on
-- private_bookings is unchanged.

ALTER TABLE private_bookings
  ADD COLUMN preferred_slots jsonb NOT NULL DEFAULT '[]';   -- ["2026-10-24T14:00:00.000Z", …]

COMMENT ON COLUMN private_bookings.status IS 'requested | proposed | booked | cancelled | no_show (completed is derived from ends_at)';
