-- People 360 · Documents (spec 056 §12). Additive only.
-- An archived document stays on the record (history, audit) but no longer counts toward
-- eligibility, alerts or the review queue. Deleting a record is a real delete.
ALTER TABLE athlete_documents ADD COLUMN archived_at timestamptz NULL;
