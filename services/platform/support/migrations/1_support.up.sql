-- support (spec 046): Support Grants, Impersonation Sessions, the requests served in them,
-- Support Tickets and the operator roster.
--
-- Tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass clause):
--   support_grants    academy-scope grants, created by an Academy Owner
--   support_tickets   contact-support submissions (message is free text: PII possible, 2 y)
-- Global by design, access enforced in code (owner-or-operator), like identity's account store:
--   account_grants          account-scope grants, keyed by the grantor's user id
--   impersonation_sessions  resolved by the authHandler before any tenant is known
--   impersonation_requests  one row per request served in a session (the Support activity view)
--   operator_roster         the closed operator set (never a tenant role)
--   operator_roster_changes append-only log of roster changes

CREATE TABLE support_grants (
  id                    uuid PRIMARY KEY,               -- sag_…
  tenant_id             uuid NOT NULL,
  grantor_user_id       uuid NOT NULL,
  grantor_name          text NOT NULL,
  impersonated_user_id  uuid NOT NULL,                  -- default: the grantor (owner)
  impersonated_name     text NOT NULL,
  root_path             text NOT NULL,                  -- the academy root (audit scope)
  reason                text NOT NULL,                  -- 10–500 chars, grantor's words
  special               boolean NOT NULL,               -- Special Allowance
  hours                 integer NOT NULL,               -- 1 | 4 | 24 | 72
  status                text NOT NULL,                  -- active → revoked | expired (forward only)
  created_at            timestamptz NOT NULL,
  expires_at            timestamptz NOT NULL,
  ended_at              timestamptz NULL,
  ended_by              uuid NULL,                      -- revoker; null = expiry
  CONSTRAINT support_grants_status_chk CHECK (status IN ('active', 'revoked', 'expired')),
  CONSTRAINT support_grants_hours_chk CHECK (hours IN (1, 4, 24, 72))
);
CREATE INDEX IF NOT EXISTS support_grants_tenant_idx ON support_grants (tenant_id);
CREATE INDEX IF NOT EXISTS support_grants_active_idx ON support_grants (status, expires_at);
ALTER TABLE support_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_grants FORCE ROW LEVEL SECURITY;
CREATE POLICY support_grants_tenant_isolation ON support_grants
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY support_grants_migration_bypass ON support_grants
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE support_tickets (
  id              uuid PRIMARY KEY,                     -- stk_…
  tenant_id       uuid NOT NULL,
  user_id         uuid NOT NULL,
  surface         text NOT NULL,                        -- console | mobile
  route           text NOT NULL,
  category        text NOT NULL,
  message         text NOT NULL,                        -- free text (PII possible)
  screenshot_ref  text NULL,                            -- fil_… (platform/files), never bytes
  app_version     text NOT NULL,
  locale          text NOT NULL,
  status          text NOT NULL,                        -- open
  created_at      timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS support_tickets_tenant_idx ON support_tickets (tenant_id);
ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets FORCE ROW LEVEL SECURITY;
CREATE POLICY support_tickets_tenant_isolation ON support_tickets
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY support_tickets_migration_bypass ON support_tickets
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE account_grants (
  id                uuid PRIMARY KEY,                   -- sag_…
  grantor_user_id   uuid NOT NULL,
  grantor_name      text NOT NULL,
  origin_tenant_id  uuid NULL,                          -- where it was granted (in-app notices)
  origin_root_path  text NULL,                          -- that academy's root (audit scope)
  reason            text NOT NULL,
  special           boolean NOT NULL,
  hours             integer NOT NULL,
  status            text NOT NULL,
  created_at        timestamptz NOT NULL,
  expires_at        timestamptz NOT NULL,
  ended_at          timestamptz NULL,
  ended_by          uuid NULL,
  CONSTRAINT account_grants_status_chk CHECK (status IN ('active', 'revoked', 'expired')),
  CONSTRAINT account_grants_hours_chk CHECK (hours IN (1, 4, 24, 72))
);
CREATE INDEX IF NOT EXISTS account_grants_grantor_idx ON account_grants (grantor_user_id);
CREATE INDEX IF NOT EXISTS account_grants_active_idx ON account_grants (status, expires_at);

CREATE TABLE impersonation_sessions (
  id                uuid PRIMARY KEY,                   -- ims_…
  grant_id          uuid NOT NULL,
  grant_kind        text NOT NULL,                      -- account | academy
  tenant_id         uuid NULL,                          -- the academy (academy grants)
  root_path         text NULL,                          -- audit scope in that academy
  operator_user_id  uuid NOT NULL,
  operator_name     text NOT NULL,
  member_user_id    uuid NOT NULL,
  member_name       text NOT NULL,
  special           boolean NOT NULL,
  status            text NOT NULL,                      -- active | ended | failed
  started_at        timestamptz NOT NULL,
  expires_at        timestamptz NOT NULL,
  ended_at          timestamptz NULL,
  end_reason        text NULL,                          -- exit | revoked | expired | failed
  CONSTRAINT impersonation_sessions_kind_chk CHECK (grant_kind IN ('account', 'academy')),
  CONSTRAINT impersonation_sessions_status_chk CHECK (status IN ('active', 'ended', 'failed'))
);
CREATE INDEX IF NOT EXISTS impersonation_sessions_grant_idx ON impersonation_sessions (grant_id);

CREATE TABLE impersonation_requests (
  id                uuid PRIMARY KEY,
  session_id        uuid NOT NULL,
  grant_id          uuid NOT NULL,
  operator_user_id  uuid NOT NULL,
  member_user_id    uuid NOT NULL,
  tenant_id         uuid NULL,
  service           text NOT NULL,
  endpoint          text NOT NULL,
  method            text NOT NULL,
  path              text NOT NULL,                      -- no query string
  outcome           text NULL,                          -- ok | error:<code> | refused:financial
  started_at        timestamptz NOT NULL,
  ended_at          timestamptz NULL
);
CREATE INDEX IF NOT EXISTS impersonation_requests_grant_idx ON impersonation_requests (grant_id, started_at);

CREATE TABLE operator_roster (
  user_id       uuid PRIMARY KEY,
  name          text NOT NULL,
  capabilities  text[] NOT NULL,                        -- support | roster
  added_by      uuid NULL,                              -- null = bootstrap
  added_at      timestamptz NOT NULL
);

CREATE TABLE operator_roster_changes (
  id            uuid PRIMARY KEY,
  user_id       uuid NOT NULL,
  change        text NOT NULL,                          -- added | removed
  capabilities  text[] NOT NULL,
  changed_by    uuid NULL,                              -- null = bootstrap
  reason        text NOT NULL,
  changed_at    timestamptz NOT NULL
);
