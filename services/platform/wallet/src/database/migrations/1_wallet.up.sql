-- wallet (row 2.21, ADR 0023): Apple / Google Wallet passes whose QR is an opaque revocable token.
-- Only the token's SHA-256 is stored; no name, date of birth or other personal data.
--
-- Tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass clause): wallet_passes

CREATE TABLE wallet_passes (
  id              uuid PRIMARY KEY,                 -- wps_…
  tenant_id       uuid NOT NULL,
  kind            text NOT NULL,                    -- membership
  subject_id      uuid NOT NULL,                    -- membership: the athlete (ath_…)
  holder_user_id  uuid NOT NULL,                    -- whose phone holds it (usr_…)
  token_hash      text NOT NULL,                    -- sha256 hex of the QR token
  status          text NOT NULL,
  root_path       text NOT NULL,                    -- the academy root (audit scope)
  created_at      timestamptz NOT NULL,
  revoked_at      timestamptz NULL,
  revoked_by      uuid NULL,
  CONSTRAINT wallet_passes_token_hash_unique UNIQUE (token_hash),
  CONSTRAINT wallet_passes_kind_chk CHECK (kind IN ('membership')),
  CONSTRAINT wallet_passes_status_chk CHECK (status IN ('active','revoked'))
);
CREATE INDEX IF NOT EXISTS wallet_passes_holder_idx ON wallet_passes (tenant_id, holder_user_id);
-- One live pass per subject and holder: issuing again revokes the previous one first.
CREATE UNIQUE INDEX IF NOT EXISTS wallet_passes_one_active_idx
  ON wallet_passes (tenant_id, kind, subject_id, holder_user_id) WHERE status = 'active';

ALTER TABLE wallet_passes ENABLE ROW LEVEL SECURITY;
ALTER TABLE wallet_passes FORCE ROW LEVEL SECURITY;
CREATE POLICY wallet_passes_tenant_isolation ON wallet_passes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY wallet_passes_migration_bypass ON wallet_passes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
