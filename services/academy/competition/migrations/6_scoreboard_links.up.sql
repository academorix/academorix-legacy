-- L-C1 (ACA-1452, flag match.scoreboardLink): a public live scoreboard link for one match.
-- A coach makes it; whoever opens it sees the counts and the team names, never a person
-- (packages/academorix/domain match/scoreboard-link.ts). The raw token is returned once at
-- creation and never stored: only its SHA-256.
-- Tenant isolation: `scoreboard_links` is tenant-owned (RLS ENABLE + FORCE, policy on
-- app.tenant_id; template: @academorix/db tenantTableSql). `scoreboard_tokens` is global by
-- design (hash + ids only, no PII): it resolves a public token to its tenant before any tenant
-- is set, exactly like development's `share_tokens`.

CREATE TABLE scoreboard_links (
  id             uuid PRIMARY KEY,                 -- sbl_…
  tenant_id      uuid NOT NULL,
  fixture_id     uuid NOT NULL,                    -- fix_…
  token_hash     text NOT NULL,                    -- SHA-256 (hex) of the token; the token is never stored
  show_opponent  boolean NOT NULL DEFAULT false,   -- the other club's name on the page
  created_by     uuid NOT NULL,                    -- usr_… (may revoke)
  created_at     timestamptz NOT NULL,
  expires_at     timestamptz NOT NULL,             -- at most 48 hours after creation
  revoked_at     timestamptz NULL,
  revoked_by     uuid NULL,
  CONSTRAINT scoreboard_links_expiry_ck CHECK (expires_at > created_at),
  CONSTRAINT scoreboard_links_hash_ck CHECK (token_hash ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX scoreboard_links_token_hash_idx ON scoreboard_links (token_hash);
CREATE INDEX scoreboard_links_fixture_idx ON scoreboard_links (tenant_id, fixture_id);

-- ─── global by design (hash + ids only) ─────────────────────────────────────────────────────
CREATE TABLE scoreboard_tokens (
  token_hash  text PRIMARY KEY,                    -- SHA-256 (hex); the token itself is never stored
  link_id     uuid NOT NULL,                       -- scoreboard_links.id in tenant_id's rows
  tenant_id   uuid NOT NULL,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz NULL
);
CREATE INDEX scoreboard_tokens_tenant_idx ON scoreboard_tokens (tenant_id);

-- scoreboard_links: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS scoreboard_links_tenant_idx ON scoreboard_links (tenant_id);
ALTER TABLE scoreboard_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE scoreboard_links FORCE ROW LEVEL SECURITY;
CREATE POLICY scoreboard_links_tenant_isolation ON scoreboard_links
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY scoreboard_links_migration_bypass ON scoreboard_links
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
