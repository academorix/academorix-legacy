-- Announcement translations (BE-2): optional per-locale title and body.
-- The announcement's default title/body are the fallback; translations override when present.
-- Only "ar" and "ru" are offered (en is the default).
ALTER TABLE announcements ADD COLUMN translations jsonb NOT NULL DEFAULT '{}';
