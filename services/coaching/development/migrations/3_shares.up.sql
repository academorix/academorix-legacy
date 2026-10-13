-- development: public share links — an expiring, revocable link to a SNAPSHOT of one
-- achievement (player card, award, goal achieved). The snapshot holds only what a stranger may
-- see (a minor's first name + last initial, no location, no photo); the raw token is returned
-- once at creation and never stored — only its SHA-256.
-- Tenant isolation: `shares` is tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id;
-- template: @academorix/db tenantTableSql). `share_tokens` is global by design (ids + hash
-- only, no PII): it resolves a public `/s/<token>` to its tenant before any tenant is set,
-- exactly like scheduling's `feed_tokens`.

CREATE TABLE shares (
  id           uuid PRIMARY KEY,                  -- shl_…
  tenant_id    uuid NOT NULL,
  token_hash   text NOT NULL,                     -- SHA-256 (hex) of the token; the token is never stored
  kind         text NOT NULL,                     -- card | award | goal | match
  subject_id   text NOT NULL,                     -- ath_ (card) / awd_ / gol_ — the owning record
  athlete_id   uuid NULL,                         -- whose achievement (null for a team share)
  locale       text NOT NULL,                     -- en | ar: the snapshot's words
  snapshot     jsonb NOT NULL,                    -- ShareSnapshot: the public page's only data
  created_by   uuid NOT NULL,                     -- usr_… (may revoke)
  created_at   timestamptz NOT NULL,
  expires_at   timestamptz NOT NULL,              -- 30 days by default, at most 90
  revoked_at   timestamptz NULL,
  revoked_by   uuid NULL
);
CREATE UNIQUE INDEX shares_token_hash_idx ON shares (token_hash);
CREATE INDEX shares_athlete_idx ON shares (athlete_id);

-- ─── global by design (hash + ids only) ─────────────────────────────────────────────────────
CREATE TABLE share_tokens (
  token_hash  text PRIMARY KEY,                   -- SHA-256 (hex); the token itself is never stored
  share_id    uuid NOT NULL,                      -- shares.id in tenant_id's rows
  tenant_id   uuid NOT NULL,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz NULL
);

-- shares: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS shares_tenant_idx ON shares (tenant_id);
ALTER TABLE shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE shares FORCE ROW LEVEL SECURITY;
CREATE POLICY shares_tenant_isolation ON shares
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY shares_migration_bypass ON shares
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
