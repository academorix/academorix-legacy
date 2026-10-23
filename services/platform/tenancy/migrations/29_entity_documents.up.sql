-- Row 12.33 (spec 051 §58): the business entity's uploaded legal documents (trade licence, VAT
-- certificate, bank letter …) for verification. A snapshot of each attached file's metadata —
-- [{ "id": "fil_…", "name", "mime", "sizeBytes" }] — never bytes or a URL: the file stays in
-- platform/files' private bucket (purpose `entity_document`, owner = the entity), and a download
-- is signed per read for `settings.tenant.view`.
ALTER TABLE business_entities
  ADD COLUMN documents jsonb NOT NULL DEFAULT '[]';
