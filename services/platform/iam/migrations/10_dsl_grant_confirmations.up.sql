-- iam: safeguarding-lead hardening (ACA-2885, CTO ruling 30 Nov).
--
-- 1. dsl_grant_confirmations: any `dsl` grant (createGrant, or an accepted request) to someone who
--    asked anyone to be the safeguarding lead, or cancelled a request, in the last 90 days is
--    refused until a DIFFERENT academy-wide owner confirms it (dsl-confirmations.ts). A refusal
--    stores one row here (or reuses the one already waiting); an owner confirms it; the grant spends
--    it once. Rows are never deleted (tenant erasure aside): they are the record of who asked for,
--    confirmed and used each confirmation.
--
--      subject_user_id  who would receive the role
--      grantor_user_id  who gives it: the createGrant caller, or the person who asked (acceptance)
--      requested_by     who was refused: the createGrant caller, or the person accepting
--      via              grant | nomination
--      nomination_id    the request being accepted (via nomination), else null
--      status           requested | confirmed | used (a row past expires_at is simply unusable)
--      confirmed_by     the owner who confirmed (never the subject or the grantor)
--      grant_id         the grant that spent it
--
-- 2. dsl_nominations.expiry_noticed_at: the hourly expiry sweep (dsl-nomination-sweep.ts) closes
--    requests past their end and tells the person who asked once; this marks the notice as handed
--    off, so a retried sweep never notifies twice.
--
-- PII: user ids only (internal; no names, no case data). Tenant isolation: RLS ENABLE + FORCE,
-- policy on app.tenant_id (the sweep's one cross-academy read uses the bypass policy, ids only).
--
-- Purpose: store the 90-day confirmations and the expiry notice mark.
-- Boundary: written only by iam's dsl-confirmations.ts, api.ts createGrant, dsl-nominations.ts and
-- dsl-nomination-sweep.ts; user ids only, never a name or a case.
-- Runtime: Postgres (iam database), applied by Encore migrations.
-- Governing contract: Linear ACA-2885; the migration-order gate (10 > iam's highest on the base, 9).

ALTER TABLE dsl_nominations ADD COLUMN expiry_noticed_at timestamptz NULL;
CREATE INDEX dsl_nominations_expired_notice_idx ON dsl_nominations (tenant_id)
  WHERE status = 'expired' AND expiry_noticed_at IS NULL;

CREATE TABLE dsl_grant_confirmations (
  id              uuid PRIMARY KEY,                -- dgc_…
  tenant_id       uuid NOT NULL,
  subject_user_id uuid NOT NULL,
  grantor_user_id uuid NOT NULL,
  requested_by    uuid NOT NULL,
  via             text NOT NULL,
  nomination_id   uuid NULL,                       -- dsl_nominations.id (no FK: purges go table by table)
  status          text NOT NULL,
  created_at      timestamptz NOT NULL,
  expires_at      timestamptz NOT NULL,
  confirmed_by    uuid NULL,
  confirmed_at    timestamptz NULL,
  used_at         timestamptz NULL,
  grant_id        uuid NULL,
  CONSTRAINT dsl_grant_confirmations_status_check
    CHECK (status IN ('requested', 'confirmed', 'used')),
  CONSTRAINT dsl_grant_confirmations_via_check
    CHECK ((via = 'grant' AND nomination_id IS NULL)
        OR (via = 'nomination' AND nomination_id IS NOT NULL)),
  CONSTRAINT dsl_grant_confirmations_confirmer_check
    CHECK (confirmed_by IS NULL
        OR (confirmed_by <> subject_user_id AND confirmed_by <> grantor_user_id
            AND confirmed_by <> requested_by)),
  CONSTRAINT dsl_grant_confirmations_confirmed_check
    CHECK ((status = 'requested') = (confirmed_by IS NULL)
       AND (confirmed_by IS NULL) = (confirmed_at IS NULL)),
  CONSTRAINT dsl_grant_confirmations_used_check
    CHECK ((status = 'used') = (used_at IS NOT NULL)),
  CONSTRAINT dsl_grant_confirmations_expiry_check CHECK (expires_at > created_at)
);
CREATE INDEX dsl_grant_confirmations_subject_idx
  ON dsl_grant_confirmations (tenant_id, subject_user_id);
CREATE INDEX dsl_grant_confirmations_open_idx ON dsl_grant_confirmations (tenant_id)
  WHERE status IN ('requested', 'confirmed');

ALTER TABLE dsl_grant_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE dsl_grant_confirmations FORCE ROW LEVEL SECURITY;
CREATE POLICY dsl_grant_confirmations_tenant_isolation ON dsl_grant_confirmations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY dsl_grant_confirmations_migration_bypass ON dsl_grant_confirmations
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
