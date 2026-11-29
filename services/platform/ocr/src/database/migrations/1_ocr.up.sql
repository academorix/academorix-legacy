-- ocr (row 12.13, ADR 0024): document reads and their extracted fields, reviewed by a person.
-- No document image is stored here: the file stays in platform/files and is read per job.
--
-- Tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass clause):
--   ocr_jobs, ocr_fields

CREATE TABLE ocr_jobs (
  id              uuid PRIMARY KEY,                 -- ocj_…
  tenant_id       uuid NOT NULL,
  kind            text NOT NULL,
  file_id         uuid NOT NULL,                    -- platform/files (fil_…), never copied
  submitted_by    uuid NOT NULL,                    -- usr_…
  root_path       text NOT NULL,                    -- the academy root (audit scope)
  status          text NOT NULL,
  failure_reason  text NULL,                        -- not_configured | engine_error | file_unavailable
  provider        text NULL,                        -- the engine adapter's key
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL,
  review_due_at   timestamptz NULL,                 -- needs_review → expired after this
  finished_at     timestamptz NULL,                 -- confirmed / discarded / expired (retention clock)
  CONSTRAINT ocr_jobs_kind_chk CHECK (kind IN (
    'passport','national_id','visa','certificate','invoice','receipt')),
  CONSTRAINT ocr_jobs_status_chk CHECK (status IN (
    'queued','processing','needs_review','confirmed','discarded','failed','expired'))
);
CREATE INDEX IF NOT EXISTS ocr_jobs_submitter_idx ON ocr_jobs (tenant_id, submitted_by, created_at DESC);

CREATE TABLE ocr_fields (
  job_id      uuid NOT NULL REFERENCES ocr_jobs (id) ON DELETE CASCADE,
  key         text NOT NULL,                        -- a field key of the job's kind (contract)
  tenant_id   uuid NOT NULL,
  value       text NULL,                            -- dates ISO, countries alpha-3, money minor units
  confidence  double precision NOT NULL,            -- 0–1; a person's edit is 1
  source      text NOT NULL,                        -- engine | mrz | user
  issue       text NULL,                            -- why it needs a person's eye
  PRIMARY KEY (job_id, key),
  CONSTRAINT ocr_fields_source_chk CHECK (source IN ('engine','mrz','user'))
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ocr_jobs','ocr_fields'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t || '_tenant_isolation', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (current_setting('app.bypass_rls', true) = 'on')
      WITH CHECK (current_setting('app.bypass_rls', true) = 'on')$p$, t || '_migration_bypass', t);
  END LOOP;
END $$;
