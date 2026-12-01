-- Training hours against a staff credential (ACA-1507, flag `safety.trainingHours`, off everywhere).
--
--   credentials.training_minutes_required  how many minutes of training the credential needs in
--                       its cycle (set by `safety.manage`); null = no target. Whole minutes,
--                       0 to 60,000 (1,000 hours).
--   credential_training one entry of training: the minutes, a short course title, the day, an
--                       optional certificate (a `staff_credential` file id in platform/files, never
--                       bytes or a public URL) and who logged it. It counts toward the credential it
--                       names (deleted with it). Tenant-owned: RLS ENABLE + FORCE with the tenant
--                       policy and the migration bypass, as every safety table. No certificate
--                       number is kept here (the credential keeps the last 4 of its reference only).
ALTER TABLE credentials ADD COLUMN IF NOT EXISTS training_minutes_required integer NULL
  CONSTRAINT credentials_training_minutes_required_check
  CHECK (training_minutes_required IS NULL OR training_minutes_required BETWEEN 0 AND 60000);

CREATE TABLE credential_training (
  id                  uuid PRIMARY KEY,           -- ctr_…
  tenant_id           uuid NOT NULL,
  credential_id       uuid NOT NULL REFERENCES credentials (id) ON DELETE CASCADE,
  staff_id            uuid NOT NULL,              -- stf_…, the credential's holder
  minutes             integer NOT NULL,
  title               text NOT NULL,
  done_on             text NOT NULL,              -- YYYY-MM-DD
  certificate_file_id uuid NULL,                  -- fil_… (purpose staff_credential)
  logged_by           uuid NULL,                  -- usr_…
  created_at          timestamptz NOT NULL,
  CONSTRAINT credential_training_minutes_check CHECK (minutes BETWEEN 1 AND 6000),
  CONSTRAINT credential_training_title_check CHECK (char_length(title) BETWEEN 1 AND 120),
  CONSTRAINT credential_training_day_check CHECK (done_on ~ '^\d{4}-\d{2}-\d{2}$')
);
CREATE INDEX credential_training_tenant_idx ON credential_training (tenant_id);
CREATE INDEX credential_training_credential_idx ON credential_training (tenant_id, credential_id, done_on);
CREATE INDEX credential_training_staff_idx ON credential_training (tenant_id, staff_id);

ALTER TABLE credential_training ENABLE ROW LEVEL SECURITY;
ALTER TABLE credential_training FORCE ROW LEVEL SECURITY;
CREATE POLICY credential_training_tenant_isolation ON credential_training
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY credential_training_migration_bypass ON credential_training
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
