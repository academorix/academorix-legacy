-- Row 2.69 (§10.13): ⌘K finds sessions by title (`scheduling/search.ts`, ILIKE '%term%');
-- a trigram GIN index keeps that off a sequential scan.
--
-- RLS: events keeps ENABLE + FORCE and its tenant policy; index only.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS events_title_trgm ON events USING gin (title gin_trgm_ops);
