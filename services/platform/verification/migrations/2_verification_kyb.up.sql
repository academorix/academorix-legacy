-- verification (backlog 17.4, complete MVP): the full status set, multiple safe reasons, minimized
-- facts, KYB parent / linked-person cases, key people, provider session routing, the outbox and
-- the retention / reconciliation bookkeeping. Still no document image, selfie, biometric, name,
-- date of birth, document number, registration number or full provider response.
--
-- Tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass clause):
--   verification_cases, verification_attempts, verification_evidence, verification_consents (1_),
--   verification_parties, verification_outbox (this file)
-- Global by design (access in code only; no personal data):
--   verification_webhook_events  provider event ledger (1_)
--   verification_session_routes  provider session id -> tenant / case / attempt (the provider calls
--                                us before any tenant is known; child KYC sessions of a KYB case
--                                carry no correlation of ours, so the route is the only way in)
--   verification_known_tenants   tenants this service holds rows for (the jobs iterate it)

-- ---- cases ---------------------------------------------------------------------------------------
ALTER TABLE verification_cases DROP CONSTRAINT verification_cases_status_chk;
ALTER TABLE verification_cases ADD CONSTRAINT verification_cases_status_chk CHECK (status IN (
  'not_required','not_started','session_created','in_progress','submitted','pending_provider',
  'awaiting_user','needs_review','verified','rejected','expired','cancelled','provider_error'));
UPDATE verification_cases SET purpose = 'staff_onboarding'
 WHERE purpose NOT IN ('staff_onboarding','guardian_step_up','tenant_admin','business_payouts');
ALTER TABLE verification_cases ADD CONSTRAINT verification_cases_purpose_chk CHECK (purpose IN (
  'staff_onboarding','guardian_step_up','tenant_admin','business_payouts'));

ALTER TABLE verification_cases
  -- safe + restricted reason codes (restricted ones never leave a reviewer surface)
  ADD COLUMN reasons               text[] NOT NULL DEFAULT '{}',
  -- sha-256 of the policy version the case ran under (proves the rules were not edited since)
  ADD COLUMN policy_hash           text NULL,
  -- minimized normalized facts: document country / type / expiry, adult yes-no; for a business the
  -- registry legal name, status, provenance, last 4 of the registration number, ownership coverage
  ADD COLUMN facts                 jsonb NOT NULL DEFAULT '{}',
  -- a linked-person case of a KYB parent (one per key person the provider asks to verify)
  ADD COLUMN parent_case_id        uuid NULL REFERENCES verification_cases (id),
  ADD COLUMN deletion_requested_at timestamptz NULL,
  ADD COLUMN closed_at             timestamptz NULL;
UPDATE verification_cases SET reasons = ARRAY[reason] WHERE reason IS NOT NULL;
ALTER TABLE verification_cases DROP COLUMN reason;
CREATE INDEX IF NOT EXISTS verification_cases_parent_idx
  ON verification_cases (tenant_id, parent_case_id) WHERE parent_case_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS verification_cases_expiry_idx
  ON verification_cases (tenant_id, expires_at) WHERE status = 'verified';
CREATE INDEX IF NOT EXISTS verification_cases_closed_idx
  ON verification_cases (tenant_id, closed_at) WHERE closed_at IS NOT NULL;

-- ---- attempts ------------------------------------------------------------------------------------
ALTER TABLE verification_attempts
  ADD COLUMN kind           text NOT NULL DEFAULT 'individual',
  ADD COLUMN reasons        text[] NOT NULL DEFAULT '{}',
  -- the provider's record time of the newest event applied (older deliveries change nothing)
  ADD COLUMN last_event_at  timestamptz NULL,
  -- the reconciliation job's last decision fetch (webhooks are dropped after two retries)
  ADD COLUMN last_polled_at timestamptz NULL;
UPDATE verification_attempts SET reasons = ARRAY[reason] WHERE reason IS NOT NULL;
ALTER TABLE verification_attempts DROP COLUMN reason;
ALTER TABLE verification_attempts ADD CONSTRAINT verification_attempts_kind_chk
  CHECK (kind IN ('individual','business'));
CREATE INDEX IF NOT EXISTS verification_attempts_open_idx
  ON verification_attempts (tenant_id, created_at) WHERE completed_at IS NULL;

-- ---- evidence references -------------------------------------------------------------------------
UPDATE verification_evidence SET evidence_type = 'identity_session' WHERE evidence_type <> 'business_session';
ALTER TABLE verification_evidence
  -- the subject asked for erasure: the provider purges retained templates too
  ADD COLUMN privacy_erasure boolean NOT NULL DEFAULT false,
  ADD COLUMN delete_attempts integer NOT NULL DEFAULT 0,
  -- a value-free error code from the last failed deletion (never a provider body)
  ADD COLUMN last_error      text NULL;
ALTER TABLE verification_evidence ADD CONSTRAINT verification_evidence_type_chk
  CHECK (evidence_type IN ('identity_session','business_session'));
CREATE UNIQUE INDEX IF NOT EXISTS verification_evidence_ref_uq
  ON verification_evidence (tenant_id, provider, provider_ref);

-- ---- key people of a KYB case --------------------------------------------------------------------
CREATE TABLE verification_parties (
  id                    uuid PRIMARY KEY,           -- vpt_…
  tenant_id             uuid NOT NULL,
  case_id               uuid NOT NULL REFERENCES verification_cases (id),  -- the KYB parent
  provider              text NOT NULL,
  provider_party_id     text NOT NULL,              -- the provider's party uuid (no name stored)
  entity_type           text NOT NULL,              -- person | company
  roles                 text[] NOT NULL DEFAULT '{}',  -- director | officer | shareholder | ubo | authorized_representative
  ownership_bp          integer NULL,               -- ownership in basis points (35 % = 3500), when disclosed
  source                text NOT NULL,              -- registry | declared (provenance)
  requires_verification boolean NOT NULL DEFAULT false,
  skipped               boolean NOT NULL DEFAULT false,
  child_case_id         uuid NULL REFERENCES verification_cases (id),
  status                text NULL,                  -- normalized status of the person's check
  updated_at            timestamptz NOT NULL,
  UNIQUE (case_id, provider, provider_party_id),
  CONSTRAINT verification_parties_entity_chk CHECK (entity_type IN ('person','company')),
  CONSTRAINT verification_parties_source_chk CHECK (source IN ('registry','declared'))
);
CREATE INDEX IF NOT EXISTS verification_parties_case_idx ON verification_parties (tenant_id, case_id);

-- ---- outbox: audit + domain events staged in the state change's transaction ----------------------
CREATE TABLE verification_outbox (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL,
  topic        text NOT NULL,                      -- audit-recorded | verification-changed
  message      jsonb NOT NULL,
  created_at   timestamptz NOT NULL,
  published_at timestamptz NULL
);
CREATE INDEX IF NOT EXISTS verification_outbox_pending_idx
  ON verification_outbox (tenant_id, created_at) WHERE published_at IS NULL;

-- ---- global routing + bookkeeping ----------------------------------------------------------------
CREATE TABLE verification_session_routes (
  provider            text NOT NULL,
  provider_session_id text NOT NULL,
  tenant_id           uuid NOT NULL,
  case_id             uuid NOT NULL,
  attempt_id          uuid NOT NULL,
  created_at          timestamptz NOT NULL,
  PRIMARY KEY (provider, provider_session_id)
);

CREATE TABLE verification_known_tenants (
  tenant_id     uuid PRIMARY KEY,
  first_seen_at timestamptz NOT NULL
);
INSERT INTO verification_known_tenants (tenant_id, first_seen_at)
  SELECT DISTINCT tenant_id, now() FROM verification_cases ON CONFLICT DO NOTHING;

ALTER TABLE verification_webhook_events
  ADD COLUMN outcome text NULL;                    -- applied | stale | unrouted | ignored

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['verification_parties','verification_outbox'] LOOP
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (tenant_id)', t || '_tenant_idx', t);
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
