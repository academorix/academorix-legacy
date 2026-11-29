-- Renumbered 15 → 19 in train 2c (two migrations were numbered 15); idempotent so a database
-- that already applied it as 15 runs it again harmlessly.
-- Custom domains, Resend-style (rows 20.15 / 20.27, ADR 0014 §7): after the DNS records check
-- out, tenancy registers the hostname with Cloudflare for SaaS, which issues the certificate.
-- The timeline the console shows is Added (created_at) → DNS verified (verified_at) →
-- Certificate issued (certificate_issued_at) → Live (live_at).
ALTER TABLE custom_domains
  ADD COLUMN IF NOT EXISTS cf_hostname_id text,            -- Cloudflare custom hostname id (null until DNS verified)
  ADD COLUMN IF NOT EXISTS cf_error text,                  -- Cloudflare's last validation error, shown when stuck
  ADD COLUMN IF NOT EXISTS certificate_issued_at timestamptz,
  ADD COLUMN IF NOT EXISTS live_at timestamptz;

-- Routing data only (hostname → tenant), global by design like `tenants`: the signed-out
-- branding-by-host lookup and the background re-check run before any tenant is known. No PII,
-- no status — the tenant-owned `custom_domains` row (RLS) stays the source of truth, and every
-- read here is confirmed against it inside withTenant.
CREATE TABLE IF NOT EXISTS custom_domain_index (
  domain_id  uuid PRIMARY KEY,
  tenant_id  uuid NOT NULL,
  hostname   text NOT NULL CHECK (hostname = lower(hostname)),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS custom_domain_index_host ON custom_domain_index (hostname);
CREATE INDEX IF NOT EXISTS custom_domain_index_created ON custom_domain_index (created_at);

-- Backfill the index from existing rows: custom_domains is under FORCE RLS, so this uses a
-- dedicated migration-bypass policy clause (the 3_signup pattern), switched off again after.
DROP POLICY IF EXISTS custom_domains_migration_bypass ON custom_domains;
CREATE POLICY custom_domains_migration_bypass ON custom_domains
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
SELECT set_config('app.bypass_rls', 'on', false);
INSERT INTO custom_domain_index (domain_id, tenant_id, hostname, created_at)
SELECT id, tenant_id, hostname, created_at FROM custom_domains
ON CONFLICT (domain_id) DO NOTHING;
SELECT set_config('app.bypass_rls', '', false);
