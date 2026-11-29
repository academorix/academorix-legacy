-- Website preview grants, stored (ACA-2463). The preview token's grant used to live only in
-- marketing's cache, and DELETE /marketing/site/v2/preview found it only through a member-index
-- cache key: an evicted key or a failed read ended nothing while the caller was told it had. This
-- row is now the source of truth: every check of a preview token or view handle also needs the
-- row, and ending a preview deletes it (found by the member, never through the cache) before the
-- cache entries are cleared. Number 44: the next free one here and on every hub ref at 2026-11-27
-- (the sites chains reach 43); re-check at merge.
--
--   token_hash   SHA-256 (base64url) of the token; the token itself is never stored.
--   user_id      the member the token was minted for (from the session, never request input).
--   expires_at   the grant's end; a renewal moves it.
--
-- No personal data beyond the member's id. Tenant-owned: RLS ENABLE + FORCE (template:
-- tenantTableSql). At most one row per member: a mint deletes the member's other rows, an end
-- deletes them all, and tenant erasure deletes the academy's.

CREATE TABLE site_preview_grants (
  token_hash  text PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  user_id     uuid NOT NULL,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL
);
CREATE INDEX site_preview_grants_member_idx ON site_preview_grants (tenant_id, user_id);

ALTER TABLE site_preview_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_preview_grants FORCE ROW LEVEL SECURITY;
CREATE POLICY site_preview_grants_tenant_isolation ON site_preview_grants
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_preview_grants_migration_bypass ON site_preview_grants
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
