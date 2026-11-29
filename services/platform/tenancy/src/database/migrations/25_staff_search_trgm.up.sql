-- Row 2.69 (§10.13): `GET /tenancy/search/staff` (`console.ts` searchStaff) matches in SQL with
-- ILIKE '%term%' on exactly these profile expressions; trigram GIN indexes keep each match off a
-- sequential scan.
--
-- RLS: structure_staff keeps ENABLE + FORCE and its tenant policy; indexes only.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS structure_staff_name_trgm ON structure_staff
  USING gin ((profile->>'name') gin_trgm_ops);
CREATE INDEX IF NOT EXISTS structure_staff_email_trgm ON structure_staff
  USING gin ((profile->>'email') gin_trgm_ops);
