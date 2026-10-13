-- The rest of people's record on the queue row (BE-2, 2026-09-30), fed by the optional
-- `details` of people.document-changed: issue date, who added / verified it, and the masked
-- number ("•••• 5678" — the full number never leaves people). Rows written before this stay
-- null until the record next changes.
ALTER TABLE doc_records
  ADD COLUMN issued_on        text NULL,
  ADD COLUMN uploaded_by      uuid NULL,
  ADD COLUMN verified_by      uuid NULL,
  ADD COLUMN verified_by_name text NULL,
  ADD COLUMN verified_at      timestamptz NULL,
  ADD COLUMN number_masked    text NULL;
