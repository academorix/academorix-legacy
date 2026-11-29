-- Emergency alerts: whether and how far the hand-off to notifications got (review of 3e9870103).
--
--   notified_at           set once the first recipients were handed off (first chunk, or a failed
--                         attempt after which notifications holds any of the alerts): from then on
--                         the alert is live for coaches and families. Null = "Not sent".
--   handed_off            recipients confirmed handed off so far (in recipient order, chunks of 500).
--   handoff_completed_at  every recipient was handed off ("Sent"). Null with notified_at set =
--                         "Sending" / "Sent to n of N" (the hand-off job carries on; Send again
--                         stages it again).
--   handoff_running       hand-off attempts running now (each adds one, and takes it off when it
--                         ends); Discard is refused while it is above 0.
--   handoff_started_at    when the latest attempt started (a marker older than 2 minutes is stale:
--                         a crashed attempt; Discard checks notifications before trusting it).
--   sent_recorded_at      a confirmed delivery recorded `emergency.sent` (once); from then on the
--                         cancel step is due. An alert assumed live after an unreadable check has
--                         notified_at but not this.
--   request_key           the idempotency key of the send that created it (unique per academy): a
--                         retry finds its broadcast even after the idempotency record is gone.
--   cancel_sessions       the sender asked to cancel the sessions (the step runs after a confirmed
--                         delivery, from whichever path sees it first: the request, Send again,
--                         Close or the job).
--   cancel_claimed_at     when a path last claimed that step: a lease (emergency-cancel.ts); a claim
--                         older than the lease with no result is taken again.
--   cancel_result         what that step did: { "cancelled": n, "notCancelled": [...] }. Null with
--                         cancel_sessions and sent_recorded_at set = the step is still pending.
--   discarded_at          staff discarded an alert nobody was told about.
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS notified_at timestamptz NULL;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS handed_off integer NOT NULL DEFAULT 0;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS handoff_completed_at timestamptz NULL;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS handoff_started_at timestamptz NULL;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS handoff_running integer NOT NULL DEFAULT 0;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS sent_recorded_at timestamptz NULL;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS request_key text NULL;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS cancel_sessions boolean NOT NULL DEFAULT false;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS cancel_claimed_at timestamptz NULL;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS cancel_result jsonb NULL;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS discarded_at timestamptz NULL;
CREATE UNIQUE INDEX IF NOT EXISTS emergency_broadcasts_request_key
  ON emergency_broadcasts (tenant_id, request_key) WHERE request_key IS NOT NULL;

-- Every broadcast stored before this migration was handed off in full at send time (the old code
-- did it inline), so it counts as sent then. The table has RLS ENABLE + FORCE and the migrator does
-- not bypass it: without the bypass this UPDATE would change no row and every live alert would
-- turn "Not sent" (review B1). migrations-backfill.test.ts runs this block as the migrator would.
-- backfill:begin
SELECT set_config('app.bypass_rls', 'on', false);
UPDATE emergency_broadcasts b
   SET notified_at = b.sent_at,
       sent_recorded_at = b.sent_at,
       handoff_completed_at = b.sent_at,
       handed_off = (SELECT count(*) FROM emergency_recipients r WHERE r.broadcast_id = b.id)
 WHERE b.notified_at IS NULL;
SELECT set_config('app.bypass_rls', '', false);
-- backfill:end
