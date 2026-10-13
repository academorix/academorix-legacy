-- assistant: interest capture before the engine exists (no model answers anything here).
--   assistant_requests  one row per "ask" — the caller's route, record kind + id (never a
--                       safeguarding / medical kind: refused at the door), the prompt as typed
--                       (the contract returns the caller's own prompts; ≤ 2000 characters) and
--                       which assistant was picked.
--   assistant_waitlist  who asked to be told at launch (one row per user per tenant).
-- Tenant isolation: both tables are tenant-owned (RLS ENABLE + FORCE, policy on
-- app.tenant_id; template: @academorix/db tenantTableSql). Reads are the caller's own rows.

CREATE TABLE assistant_requests (
  id           uuid PRIMARY KEY,                    -- air_…
  tenant_id    uuid NOT NULL,
  user_id      uuid NOT NULL,                       -- usr_… (the asker)
  route        text NOT NULL,
  kind         text NULL,
  record_id    text NULL,
  prompt       text NOT NULL DEFAULT '',            -- empty for a plain "notify me"
  assistant    text NULL,                           -- coach | academy | athlete | parent
  notify       boolean NOT NULL,
  created_at   timestamptz NOT NULL
);
CREATE INDEX assistant_requests_user_idx ON assistant_requests (user_id, created_at DESC);

CREATE TABLE assistant_waitlist (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL,
  user_id      uuid NOT NULL,                       -- usr_…
  created_at   timestamptz NOT NULL
);
CREATE UNIQUE INDEX assistant_waitlist_user_idx ON assistant_waitlist (tenant_id, user_id);

-- assistant_requests: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_requests_tenant_idx ON assistant_requests (tenant_id);
ALTER TABLE assistant_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_requests_tenant_isolation ON assistant_requests
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_requests_migration_bypass ON assistant_requests
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- assistant_waitlist: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_waitlist_tenant_idx ON assistant_waitlist (tenant_id);
ALTER TABLE assistant_waitlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_waitlist FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_waitlist_tenant_isolation ON assistant_waitlist
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_waitlist_migration_bypass ON assistant_waitlist
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
