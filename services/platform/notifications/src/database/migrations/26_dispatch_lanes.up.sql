-- Batched delivery with a priority lane (ACA-2242), on top of ACA-2185's `provider_call_at`.
--
--   priority        the order a dispatcher takes due rows in, lowest first: 0 = a safeguarding
--                   (emergency) push, 1 = a safeguarding email / SMS / WhatsApp, 5 = every other
--                   transactional notice, 8 = bulk (announcements, marketing). The urgent lane
--                   only ever takes 0 and 1, so an emergency never waits behind a bulk send.
--   claimed_until   the claim's lease. `provider_call_at` (migration 22) is now committed right
--                   before EVERY provider call, so a row `sending` whose lease ran out with no
--                   mark never reached a provider: it goes back to `queued` and the next run sends
--                   it, exactly once. A row with the mark may have been sent and stays the
--                   reaper's (failed for a person).
--
-- Existing rows keep the old meaning: priority 5, no lease (a `sending` row without a lease is the
-- reaper's, as ACA-2185 left it).

ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS priority integer NOT NULL DEFAULT 5;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS claimed_until timestamptz NULL;

-- The lane claim: due rows of one academy in priority order.
CREATE INDEX IF NOT EXISTS deliveries_lane_idx
  ON deliveries (tenant_id, priority, send_at)
  WHERE status IN ('queued', 'failed');

-- The release of interrupted claims.
CREATE INDEX IF NOT EXISTS deliveries_claimed_idx
  ON deliveries (tenant_id, claimed_until)
  WHERE status = 'sending';
