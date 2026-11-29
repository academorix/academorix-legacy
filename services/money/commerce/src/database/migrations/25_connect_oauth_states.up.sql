-- "I already have a Stripe account" (feedback #19): the one-time `state` of a Stripe Connect OAuth
-- round trip, bound to the academy that started it and the user who did (never trusted from the
-- return URL). Single-use (deleted on completion) and short-lived. Tenant-owned: RLS ENABLE + FORCE.
CREATE TABLE connect_oauth_states (
  nonce      text PRIMARY KEY,
  tenant_id  uuid NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX connect_oauth_states_tenant_idx ON connect_oauth_states (tenant_id);
ALTER TABLE connect_oauth_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE connect_oauth_states FORCE ROW LEVEL SECURITY;
CREATE POLICY connect_oauth_states_tenant_isolation ON connect_oauth_states
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY connect_oauth_states_migration_bypass ON connect_oauth_states
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
