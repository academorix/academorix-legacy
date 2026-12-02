-- ACA-2983: a webhook delivery older than the replay window is acked and dropped (ACA-2952, flag
-- wearables.webhookAuthV2), and nothing fetched it again. The intake now counts each dropped stale
-- event on the Footbar user's link rows, and a daily reconcile (`wearables-webhook-reconcile`)
-- re-reads only those users' recent sessions through the API and imports any that are missing.
-- Counts and times only (no body, no session id); global by design like the rest of footbar_users.
--   stale_events  dropped stale deliveries not yet reconciled
--   stale_since   when the first of them arrived (the reconcile's look-back and ordering)
--   reconciled_at when the last reconcile settled the link
ALTER TABLE footbar_users
  ADD COLUMN IF NOT EXISTS stale_events integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stale_since timestamptz NULL,
  ADD COLUMN IF NOT EXISTS reconciled_at timestamptz NULL;
