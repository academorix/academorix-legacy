-- messaging: mentions and full-text search
-- 
-- Adds:
-- - mentions column on messages (uuid[] of thread-member user ids)
-- - Full-text search index on message bodies using 'simple' configuration (works for Arabic and Russian)
--
-- The messages_guard trigger is NOT modified (messages are never edited).

ALTER TABLE messages ADD COLUMN mentions uuid[] NOT NULL DEFAULT '{}';

CREATE INDEX messages_body_fts_idx ON messages USING gin (to_tsvector('simple', body));
