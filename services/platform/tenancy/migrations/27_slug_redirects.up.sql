-- Workspace address changes (ADR 0014 §2, row 20.37). When an academy changes its slug, the old
-- host keeps a 301 to the new one for 90 days, and nobody else can claim the old slug meanwhile.
-- Routing data only (old slug → tenant), global by design like `tenants` and
-- `custom_domain_index`: the console Worker looks it up before anyone signs in. No PII.
-- A row past `expires_at` is ignored (and overwritten if that slug moves again).
CREATE TABLE IF NOT EXISTS tenant_slug_redirects (
  old_slug   text PRIMARY KEY CHECK (old_slug = lower(old_slug)),
  tenant_id  uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tenant_slug_redirects_tenant ON tenant_slug_redirects (tenant_id);
