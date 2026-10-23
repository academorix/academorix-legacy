-- Background jobs: what the job is doing now (a short key the console words, e.g. "athletes").
-- No record content. Nullable: existing rows and jobs that don't report a step stay null.
ALTER TABLE background_jobs ADD COLUMN step text NULL;
