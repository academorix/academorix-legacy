-- Short links + QR (backlog 11.7). A link is a signed code (short-link-codes.ts) that redirects
-- to an http(s) target with the house UTM convention applied; it can expire and be revoked.
-- Scans are (link, UTC day) counters only: no IP, user agent, device or user id.
CREATE TABLE short_links (
  id          uuid PRIMARY KEY,               -- slk_…
  tenant_id   uuid NOT NULL,
  code        text NOT NULL UNIQUE,
  label       text NOT NULL,
  target_url  text NOT NULL,                  -- UTM already applied
  expires_at  timestamptz NULL,
  revoked_at  timestamptz NULL,
  created_by  uuid NOT NULL,
  created_at  timestamptz NOT NULL
);
CREATE INDEX short_links_tenant_idx ON short_links (tenant_id, created_at DESC);

CREATE TABLE short_link_scans (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  link_id     uuid NOT NULL,
  day         date NOT NULL,
  scans       integer NOT NULL DEFAULT 0,
  CONSTRAINT short_link_scans_link_day_key UNIQUE (link_id, day)
);
CREATE INDEX short_link_scans_tenant_idx ON short_link_scans (tenant_id, link_id);

-- The public resolver's index: code -> tenant, so it can enter that tenant before reading the
-- link. Global by design (a scanner has no tenant); it holds no personal data.
CREATE TABLE short_link_codes (
  code        text PRIMARY KEY,
  tenant_id   uuid NOT NULL
);

-- short_links: RLS (tenantTableSql)
ALTER TABLE short_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE short_links FORCE ROW LEVEL SECURITY;
CREATE POLICY short_links_tenant_isolation ON short_links
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY short_links_migration_bypass ON short_links
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- short_link_scans: RLS (tenantTableSql)
ALTER TABLE short_link_scans ENABLE ROW LEVEL SECURITY;
ALTER TABLE short_link_scans FORCE ROW LEVEL SECURITY;
CREATE POLICY short_link_scans_tenant_isolation ON short_link_scans
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY short_link_scans_migration_bypass ON short_link_scans
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
