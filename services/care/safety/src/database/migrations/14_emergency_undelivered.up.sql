-- An emergency alert that could not be delivered to a recipient (ACA-2242, CTO ruling 25 Nov).
--
--   undelivered_at   when notifications reported the recipient's emergency push failed for good
--                    (topic `emergency-delivery-failed`: the one re-send failed, or the delivery was
--                    found unfinished twice). The roll-call shows the recipient "not delivered"
--                    until they acknowledge; the emergency heartbeat is unhealthy while any such
--                    recipient of the last 24 h has not acknowledged. Null = no failure reported.
--
-- Additive only: one nullable column, no backfill. RLS ENABLE + FORCE and the tenant policy are
-- unchanged. A timestamp only, no person, no text.
ALTER TABLE emergency_recipients ADD COLUMN IF NOT EXISTS undelivered_at timestamptz NULL;

-- The heartbeat's count: recipients not delivered and not acknowledged.
CREATE INDEX IF NOT EXISTS emergency_recipients_undelivered_idx
  ON emergency_recipients (undelivered_at)
  WHERE undelivered_at IS NOT NULL AND ack_at IS NULL;
