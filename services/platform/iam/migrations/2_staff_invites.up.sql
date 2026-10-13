-- Staff invites (BE-2, 2026-09-30): an owner / admin invites a coach or front-desk member by
-- email; the invitee signs in and accepts, which gives the role (iam grant) and the academy
-- membership. Only a SHA-256 of the invite token is stored — the token travels in the email.
-- PII: the invitee's email and name (deleted with the invite's tenant). RLS ENABLE + FORCE.

CREATE TABLE staff_invites (
  id              uuid PRIMARY KEY,               -- sti_…
  tenant_id       uuid NOT NULL,
  email           text NOT NULL,                  -- PII, normalised lower-case
  name            text NOT NULL,                  -- PII
  role            text NOT NULL,                  -- coach | head_coach | front_desk
  scope_ids       text[] NOT NULL,                -- the nodes the grant goes on (teams, or the root)
  token_hash      text NOT NULL,
  status          text NOT NULL,                  -- pending | accepted | revoked
  invited_by      uuid NOT NULL,
  invited_by_name text NOT NULL,
  created_at      timestamptz NOT NULL,
  expires_at      timestamptz NOT NULL,
  accepted_at     timestamptz NULL,
  accepted_by     uuid NULL,
  revoked_at      timestamptz NULL
);
CREATE UNIQUE INDEX staff_invites_token_idx ON staff_invites (tenant_id, token_hash);
CREATE INDEX staff_invites_status_idx ON staff_invites (tenant_id, status);

ALTER TABLE staff_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_invites FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_invites_tenant_isolation ON staff_invites
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY staff_invites_migration_bypass ON staff_invites
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
