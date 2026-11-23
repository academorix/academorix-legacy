-- Announcements fan out in the background (ACA-2120): `POST /notifications/admin/announcements`
-- records the announcement as `sending` and publishes `announcement-fanout` batches; the
-- subscription writes one inbox row per recipient (data.announcementId, deduped on
-- (tenant_id, recipient_user_id, dedupe_key) by notifications_recipient_dedupe_key) and the
-- announcement turns `sent` once every recipient has one. `announcements.status` is now
-- scheduled | sending | sent (a text column; no constraint to change).
--
-- This index serves the per-batch "already delivered" check, the completion count and the
-- feed's progress (inbox rows joined to their deliveries) without scanning the academy's inbox.
-- Ids only; tenant isolation is the existing notifications policy (RLS ENABLE + FORCE).
CREATE INDEX IF NOT EXISTS notifications_announcement_idx
  ON notifications (tenant_id, (data->>'announcementId'))
  WHERE category = 'announcements';

-- The progress join reads deliveries by notification.
CREATE INDEX IF NOT EXISTS deliveries_notification_idx ON deliveries (tenant_id, notification_id);
