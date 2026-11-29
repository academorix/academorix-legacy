-- Outside assistants (the billing MCP connector): a member's consent for one connected app
-- (docs/plans/ai-full-scope-2026-11-11.md §14), behind `ai.connectors.consent` (off by default).
--
-- assistant_connector_grants: one row per consent a member gave an outside assistant in this
-- academy: the app's id and display name, the scopes (billing.read, bookings.with_confirmation;
-- paying is never a scope), when it was given, when it expires (90 days), last used and revoked.
-- The connector token is shown once and stored only as its SHA-256 (token_hash). The member's own
-- rows; the academy's owners see them only through the audit log. Erased with the member and the
-- academy; purged 30 days after expiry or revocation (jobs.ts).

CREATE TABLE assistant_connector_grants (
  id            uuid PRIMARY KEY,                -- acg_…
  tenant_id     uuid NOT NULL,
  user_id       uuid NOT NULL,                   -- usr_… (the member who consented)
  client_id     text NOT NULL,                   -- the outside assistant's id
  client_name   text NOT NULL,                   -- its display name (≤ 60 characters)
  scopes        text[] NOT NULL,                 -- ⊂ { billing.read, bookings.with_confirmation }
  token_hash    text NOT NULL,                   -- SHA-256 hex of the connector token
  created_at    timestamptz NOT NULL,
  expires_at    timestamptz NOT NULL,            -- created_at + 90 days
  last_used_at  timestamptz NULL,
  revoked_at    timestamptz NULL,
  CONSTRAINT assistant_connector_grants_client_chk CHECK (char_length(client_id) BETWEEN 2 AND 64),
  CONSTRAINT assistant_connector_grants_name_chk CHECK (char_length(client_name) BETWEEN 1 AND 60),
  CONSTRAINT assistant_connector_grants_scopes_chk CHECK (
    cardinality(scopes) >= 1
    AND scopes <@ ARRAY['billing.read', 'bookings.with_confirmation']::text[]
  ),
  CONSTRAINT assistant_connector_grants_hash_chk CHECK (char_length(token_hash) = 64)
);
CREATE UNIQUE INDEX assistant_connector_grants_token_uidx ON assistant_connector_grants (token_hash);
CREATE INDEX assistant_connector_grants_user_idx ON assistant_connector_grants (tenant_id, user_id);
CREATE INDEX assistant_connector_grants_expiry_idx ON assistant_connector_grants (tenant_id, expires_at);

-- assistant_connector_grants: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_connector_grants_tenant_idx ON assistant_connector_grants (tenant_id);
ALTER TABLE assistant_connector_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_connector_grants FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_connector_grants_tenant_isolation ON assistant_connector_grants
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_connector_grants_migration_bypass ON assistant_connector_grants
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
