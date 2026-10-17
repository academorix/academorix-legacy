-- Row 20.21 (extends 11.7): short links on go.academorix.com for SMS, WhatsApp, push and QR.
-- A code is 10 random base62 chars. A scan records only (code, UTC day) counts — no IP, user
-- agent, device or user id. The public resolver finds a code's tenant through the bypass clause
-- (short-links.ts `tenantOfCode`, the one cross-academy read); everything else runs in withTenant.
CREATE TABLE short_links (
  code        text PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  target      text NOT NULL,                      -- http(s) URL on an Academorix host
  channel     text NOT NULL,                      -- sms | whatsapp | push | qr
  created_at  timestamptz NOT NULL,
  expires_at  timestamptz NULL,
  revoked_at  timestamptz NULL
);

CREATE INDEX IF NOT EXISTS short_links_tenant_idx ON short_links (tenant_id);
ALTER TABLE short_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE short_links FORCE ROW LEVEL SECURITY;
CREATE POLICY short_links_tenant_isolation ON short_links
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY short_links_migration_bypass ON short_links
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE short_link_scans (
  tenant_id  uuid NOT NULL,
  code       text NOT NULL REFERENCES short_links (code) ON DELETE CASCADE,
  day        date NOT NULL,
  scans      integer NOT NULL DEFAULT 0,
  PRIMARY KEY (code, day)
);

CREATE INDEX IF NOT EXISTS short_link_scans_tenant_idx ON short_link_scans (tenant_id);
ALTER TABLE short_link_scans ENABLE ROW LEVEL SECURITY;
ALTER TABLE short_link_scans FORCE ROW LEVEL SECURITY;
CREATE POLICY short_link_scans_tenant_isolation ON short_link_scans
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY short_link_scans_migration_bypass ON short_link_scans
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
