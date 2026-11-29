-- Emergency roll-call: why a recipient was not delivered, and staff confirming they reached them
-- another way (ACA-2251, completes ACA-2242).
--
--   undelivered_reason  'failed' (the emergency push and its one re-send failed: the heartbeat
--                       counts these) or 'no_device' (no working device: no push token, or the
--                       provider answered "bounced"; stale tokens are common, so the heartbeat
--                       never counts these). Null on rows reported before this column = 'failed'.
--   ack_by, ack_by_name the staff member who confirmed, when closing the alert, that they reached
--                       this recipient another way (ack_status 'reached'). Null = the recipient
--                       acknowledged themself. The name is the staff member's, as sent_by_name.
--
-- Additive only: three nullable columns, no backfill. RLS ENABLE + FORCE and the tenant policy are
-- unchanged.
ALTER TABLE emergency_recipients ADD COLUMN IF NOT EXISTS undelivered_reason text NULL
  CONSTRAINT emergency_recipients_undelivered_reason_check
  CHECK (undelivered_reason IS NULL OR undelivered_reason IN ('failed', 'no_device'));
ALTER TABLE emergency_recipients ADD COLUMN IF NOT EXISTS ack_by uuid NULL;
ALTER TABLE emergency_recipients ADD COLUMN IF NOT EXISTS ack_by_name text NULL;
