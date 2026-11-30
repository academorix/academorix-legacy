-- iam: naming the safeguarding lead (ACA-2881). An owner or admin (`iam.grants.manage` on the
-- academy root) asks ANOTHER active staff member to be the designated safeguarding lead; nothing
-- changes until that person accepts from their own session with a fresh second factor, which
-- gives them the `dsl` grant (the go-live `safeguarding_lead` requirement reads the rota that
-- grant feeds). The offer runs for 7 days; the person asking or any other owner or admin can
-- cancel it; the person asked can decline it. Rows are never deleted (tenant erasure aside): a
-- closed offer keeps who asked whom, which the round-trip rule reads (dsl-nominations-rules.ts).
--
--   status       pending | accepted | declined | cancelled | expired (a pending row past
--                expires_at reads as expired and is closed as such on the next write)
--   nominated_by the member who asked (AuthData, never a request field)
--   decided_by   who accepted, declined or cancelled it
--   grant_id     the `dsl` grant an acceptance gave (null when they already held one)
--
-- PII: user ids only (internal; no names, no case data). At most one open offer per academy.
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id.
--
-- Purpose: store requests to be the safeguarding lead (who asked whom, outcome, the grant given).
-- Boundary: written only by iam's dsl-nominations.ts; user ids only, never a name or a case.
-- Runtime: Postgres (iam database), applied by Encore migrations.
-- Governing contract: Linear ACA-2881; the migration-order gate (9 > iam's highest on the base, 8).

CREATE TABLE dsl_nominations (
  id              uuid PRIMARY KEY,                -- dsn_…
  tenant_id       uuid NOT NULL,
  nominee_user_id uuid NOT NULL,
  nominated_by    uuid NOT NULL,
  status          text NOT NULL,
  created_at      timestamptz NOT NULL,
  expires_at      timestamptz NOT NULL,
  decided_at      timestamptz NULL,
  decided_by      uuid NULL,
  grant_id        uuid NULL,
  CONSTRAINT dsl_nominations_status_check
    CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  CONSTRAINT dsl_nominations_not_self CHECK (nominee_user_id <> nominated_by),
  CONSTRAINT dsl_nominations_expiry_check CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX dsl_nominations_one_open_idx ON dsl_nominations (tenant_id)
  WHERE status = 'pending';
CREATE INDEX dsl_nominations_nominee_idx ON dsl_nominations (tenant_id, nominee_user_id);
CREATE INDEX dsl_nominations_nominator_idx ON dsl_nominations (tenant_id, nominated_by);

ALTER TABLE dsl_nominations ENABLE ROW LEVEL SECURITY;
ALTER TABLE dsl_nominations FORCE ROW LEVEL SECURITY;
CREATE POLICY dsl_nominations_tenant_isolation ON dsl_nominations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY dsl_nominations_migration_bypass ON dsl_nominations
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
