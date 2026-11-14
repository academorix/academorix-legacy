-- Emergency alerts that were stored but never handed to notifications (review of 3e9870103, M1).
--
--   notified_at      set once the alert was handed off (first send or "Send again"). While null
--                    the alert is "Not sent": staff see it with Send again / Discard; coaches and
--                    families never see it, and it counts in no roll-call figure.
--   request_key      the idempotency key of the send that created it (unique per academy): a retry
--                    finds its broadcast even after the idempotency record is gone.
--   cancel_sessions  the sender asked to cancel the sessions; "Send again" runs that step too.
--   discarded_at     staff discarded an unsent alert (never one that was sent).
--
-- Every broadcast stored before this migration was handed off at send time (the old code swallowed
-- a failed hand-off), so they count as notified at their send time.
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS notified_at timestamptz NULL;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS request_key text NULL;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS cancel_sessions boolean NOT NULL DEFAULT false;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS discarded_at timestamptz NULL;
UPDATE emergency_broadcasts SET notified_at = sent_at WHERE notified_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS emergency_broadcasts_request_key
  ON emergency_broadcasts (tenant_id, request_key) WHERE request_key IS NOT NULL;
