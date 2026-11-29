-- verification (backlog 17.4): cases, attempts, evidence references, consent records, webhook ledger.
-- No document image, selfie, biometric template or full provider response is ever stored.
--
-- Tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass clause):
--   verification_cases, verification_attempts, verification_evidence, verification_consents
-- Global by design (the provider calls us before any tenant is known; access in code only):
--   verification_webhook_events  one row per provider event (idempotency + replay ledger)

CREATE TABLE verification_cases (
  id              uuid PRIMARY KEY,                 -- vcs_…
  tenant_id       uuid NOT NULL,
  subject_kind    text NOT NULL,                    -- individual (organization: KYB slice)
  subject_user_id uuid NULL,                        -- the person verified (usr_…)
  purpose         text NOT NULL,                    -- staff_onboarding | guardian_step_up | tenant_admin
  country         text NULL,                        -- ISO 3166-1 alpha-2, as claimed
  root_path       text NOT NULL,                    -- the academy root (audit scope for system writes)
  policy_version  text NOT NULL,
  status          text NOT NULL,
  reason          text NULL,                        -- safe reason code, never free text
  requested_by    uuid NOT NULL,
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL,
  verified_at     timestamptz NULL,
  expires_at      timestamptz NULL,
  CONSTRAINT verification_cases_status_chk CHECK (status IN (
    'not_started','session_created','in_progress','submitted','needs_review','verified',
    'rejected','expired','cancelled','provider_error')),
  CONSTRAINT verification_cases_kind_chk CHECK (subject_kind IN ('individual','organization'))
);
CREATE INDEX IF NOT EXISTS verification_cases_tenant_idx ON verification_cases (tenant_id, subject_user_id);

CREATE TABLE verification_attempts (
  id                  uuid PRIMARY KEY,             -- vat_…
  tenant_id           uuid NOT NULL,
  case_id             uuid NOT NULL REFERENCES verification_cases (id),
  attempt_no          integer NOT NULL,
  provider            text NOT NULL,
  provider_session_id text NOT NULL,
  result              text NULL,                    -- normalized status of this attempt
  reason              text NULL,
  created_at          timestamptz NOT NULL,
  completed_at        timestamptz NULL,
  UNIQUE (provider, provider_session_id),
  UNIQUE (case_id, attempt_no)
);
CREATE INDEX IF NOT EXISTS verification_attempts_case_idx ON verification_attempts (tenant_id, case_id);

CREATE TABLE verification_evidence (
  id              uuid PRIMARY KEY,                 -- vev_…
  tenant_id       uuid NOT NULL,
  case_id         uuid NOT NULL REFERENCES verification_cases (id),
  provider        text NOT NULL,
  provider_ref    text NOT NULL,                    -- the provider's session / evidence id
  evidence_type   text NOT NULL,                    -- id_document | selfie | liveness | registry
  collected_at    timestamptz NOT NULL,
  delete_after    timestamptz NOT NULL,             -- retention deadline
  deleted_at      timestamptz NULL
);
CREATE INDEX IF NOT EXISTS verification_evidence_due_idx ON verification_evidence (delete_after) WHERE deleted_at IS NULL;

CREATE TABLE verification_consents (
  id              uuid PRIMARY KEY,                 -- vcn_…
  tenant_id       uuid NOT NULL,
  case_id         uuid NOT NULL REFERENCES verification_cases (id),
  subject_user_id uuid NOT NULL,                    -- who consented (the person, or the guardian)
  purpose         text NOT NULL,
  notice_version  text NOT NULL,
  locale          text NOT NULL,
  recorded_at     timestamptz NOT NULL,
  withdrawn_at    timestamptz NULL
);
CREATE INDEX IF NOT EXISTS verification_consents_case_idx ON verification_consents (tenant_id, case_id);

CREATE TABLE verification_webhook_events (
  provider      text NOT NULL,
  event_key     text NOT NULL,                      -- provider session id + status + timestamp
  received_at   timestamptz NOT NULL,
  PRIMARY KEY (provider, event_key)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['verification_cases','verification_attempts','verification_evidence','verification_consents'] LOOP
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
