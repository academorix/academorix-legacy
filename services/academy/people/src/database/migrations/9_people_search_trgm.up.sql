-- Row 2.69 (§10.13): `GET /people/search` (`search.ts`) matches in SQL with ILIKE '%term%' on
-- exactly these expressions; trigram GIN indexes keep each match off a sequential scan.
--
-- RLS: every table keeps ENABLE + FORCE and its tenant policy; indexes only.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS athletes_full_name_trgm ON athletes
  USING gin ((first_name || ' ' || last_name) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS guardians_full_name_trgm ON guardians
  USING gin ((first_name || ' ' || last_name) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS guardians_email_trgm ON guardians USING gin (email gin_trgm_ops);
CREATE INDEX IF NOT EXISTS athlete_documents_label_trgm ON athlete_documents
  USING gin (label gin_trgm_ops);
CREATE INDEX IF NOT EXISTS team_refs_name_trgm ON team_refs USING gin (name gin_trgm_ops);
