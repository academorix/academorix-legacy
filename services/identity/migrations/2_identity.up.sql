-- identity: persons (global by design) and academy memberships.
-- memberships RLS admits two keys: the active tenant (app.tenant_id) or the row's own user
-- (app.user_id, set from AuthData by withUser) — the switcher reads it before a tenant is active.

CREATE TABLE persons (
  id          uuid PRIMARY KEY,                  -- UUIDv7; public id per_… (the cross-academy person)
  given_name  text NOT NULL,                     -- PII
  family_name text NOT NULL,                     -- PII
  created_at  timestamptz NOT NULL
);

CREATE TABLE memberships (
  id             uuid PRIMARY KEY,               -- public id tmb_…
  tenant_id      uuid NOT NULL,                  -- the academy
  user_id        uuid NOT NULL,                  -- the Better Auth user (user.id)
  personas       text[] NOT NULL DEFAULT '{}',   -- coach | family | athlete (presentation only)
  status         text NOT NULL,                  -- active | suspended | left
  last_active_at timestamptz NULL,
  created_at     timestamptz NOT NULL,
  CONSTRAINT memberships_tenant_user_key UNIQUE (tenant_id, user_id)
);
CREATE INDEX memberships_user_idx ON memberships (user_id);
CREATE INDEX IF NOT EXISTS memberships_tenant_idx ON memberships (tenant_id);
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY memberships_tenant_isolation ON memberships
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              OR user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);
