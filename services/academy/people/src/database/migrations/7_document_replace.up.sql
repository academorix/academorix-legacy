-- People 360 · Documents: replace an expired or rejected record (spec 056 §12, row 2.62).
-- Additive only. The old row is archived (out of every count) and points at its replacement;
-- its file stays readable to documents.manage.
ALTER TABLE athlete_documents ADD COLUMN replaced_by_id uuid NULL;
