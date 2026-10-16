-- Cloudflare for SaaS custom hostname TLS status (spec 049, S.12).
-- A verified custom domain gets a Cloudflare for SaaS custom hostname; these columns
-- track the TLS provisioning and the Cloudflare hostname id for the zone we own.
--
--   tls_status       none (pre-verification) | pending_tls | active | failed | not_configured
--                    (without a Cloudflare token or zone id the state stays not_configured)
--   cf_hostname_id  Cloudflare custom hostname id (e.g. "abc123def456")
--   tls_error       Short human-readable error when tls_status = 'failed' (no token in the string)
--   tls_checked_at  When a pending_tls row was last refreshed (rate-limited to once per 30s)
ALTER TABLE custom_domains
  ADD COLUMN tls_status text NOT NULL DEFAULT 'none'
    CHECK (tls_status IN ('none', 'pending_tls', 'active', 'failed', 'not_configured')),
  ADD COLUMN cf_hostname_id text,
  ADD COLUMN tls_error text,
  ADD COLUMN tls_checked_at timestamptz;
