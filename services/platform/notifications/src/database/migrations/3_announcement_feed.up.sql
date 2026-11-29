-- Announcements feed (BE-2, 2026-09-30): the audience as read ("Guardians in U12 Lions"),
-- resolved from scope / team names when the announcement is sent or scheduled, so the feed
-- never has to look names up again. Public text only (no recipient ids, no child names).
ALTER TABLE announcements ADD COLUMN audience_label text NULL;
