-- Background jobs (row 20.14): the file an export job made, as its platform/files public id.
-- An id only — the bytes stay in the private bucket and are signed on demand for the member who
-- started the job. Nullable: imports, sample data and bulk sends make no file.
ALTER TABLE background_jobs ADD COLUMN file_id text NULL;
