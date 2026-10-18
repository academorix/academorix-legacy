-- Row 2.69 (§10.13): ⌘K finds leads by the contact's full name (`crm/search.ts`, ILIKE
-- '%term%' on exactly this expression); a trigram GIN index keeps that off a sequential scan.
--
-- RLS: leads keeps ENABLE + FORCE and its tenant policy; index only.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS leads_contact_name_trgm ON leads
  USING gin (((contact->>'firstName') || ' ' || (contact->>'lastName')) gin_trgm_ops);
