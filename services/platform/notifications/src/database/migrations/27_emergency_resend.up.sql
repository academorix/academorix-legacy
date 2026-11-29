-- An emergency push the provider may have seen is sent once more (ACA-2242, CTO ruling 25 Nov).
--
--   resent_at                 set when the reaper finds a priority-0 delivery (an emergency push)
--                             marked (`provider_call_at`) but unfinished and puts it back to
--                             `queued` for ONE more send, with the same delivery id as the
--                             provider's idempotency key. Null = never re-sent. A row found
--                             unfinished again, or whose re-send fails, becomes `failed` for good.
--   undelivered_reported_at   when a priority-0 emergency delivery that failed for good was reported
--                             to safety (topic `emergency-delivery-failed`: the roll-call shows the
--                             recipient "not delivered" and the emergency heartbeat goes unhealthy).
--                             Null on a failed row = not reported yet (the deliveries cron retries).
--
-- Additive only: two nullable columns, no backfill. RLS ENABLE + FORCE and the tenant policy are
-- unchanged. Timestamps only, no person, no text.
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS resent_at timestamptz NULL;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS undelivered_reported_at timestamptz NULL;

-- The report sweep: emergency pushes that failed for good and are not reported yet.
CREATE INDEX IF NOT EXISTS deliveries_undelivered_idx
  ON deliveries (tenant_id, updated_at)
  WHERE priority = 0 AND status = 'failed' AND next_retry_at IS NULL
    AND undelivered_reported_at IS NULL;
