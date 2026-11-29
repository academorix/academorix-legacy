-- Academy website visibility (Website → Visibility, 27 Nov 2026): who may see the public site.
-- One row per academy that CHOSE a mode; no row = the mode follows the published state (coming
-- soon until the first publish, live after it), so every site that was live before stays live.
-- Number 46: the next free one here and on every hub ref at 2026-11-27 (45 is job_inputs).
--
--   mode               coming_soon | password | live | maintenance (domain SITE_VISIBILITY_MODES)
--   password_hash      the preview password as scrypt (`@academorix/backend-kit/password-hash`);
--                      never the password. Kept when the mode moves away, so switching back needs
--                      no new password; replaced by every new password.
--   access_key         32 random bytes (base64url) that sign the visitor's access cookie for this
--                      site; a new one with every new password, so every earlier cookie ends.
--   maintenance_until  the end of a maintenance window shown on the page, or null.
--   contact_phone / contact_email  what the holding page offers to reach the academy: the
--                      academy's own public contact details, typed for this page.
--   changed_by         the member (user id) who last changed it.
--
-- No personal data beyond the member's id and the academy's own public contact. Tenant-owned:
-- RLS ENABLE + FORCE (template: tenantTableSql). Deleted by tenant erasure.

CREATE TABLE site_visibility (
  tenant_id          uuid PRIMARY KEY,
  mode               text NOT NULL,
  password_hash      text NULL,
  access_key         text NULL,
  maintenance_until  timestamptz NULL,
  contact_phone      text NULL,
  contact_email      text NULL,
  changed_by         uuid NOT NULL,
  changed_at         timestamptz NOT NULL,
  CONSTRAINT site_visibility_mode_check
    CHECK (mode IN ('coming_soon', 'password', 'live', 'maintenance')),
  CONSTRAINT site_visibility_password_check
    CHECK (mode <> 'password' OR (password_hash IS NOT NULL AND access_key IS NOT NULL)),
  CONSTRAINT site_visibility_hash_check
    CHECK (password_hash IS NULL OR password_hash LIKE 'scrypt$%'),
  CONSTRAINT site_visibility_contact_check
    CHECK (
      (contact_phone IS NULL OR length(contact_phone) <= 32)
      AND (contact_email IS NULL OR length(contact_email) <= 254)
    )
);

ALTER TABLE site_visibility ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_visibility FORCE ROW LEVEL SECURITY;
CREATE POLICY site_visibility_tenant_isolation ON site_visibility
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_visibility_migration_bypass ON site_visibility
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
