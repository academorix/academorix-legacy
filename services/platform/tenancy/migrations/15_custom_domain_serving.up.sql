-- Custom-domain serving (row 15.23, ADR-0014 §7). A verified hostname is registered as a
-- Cloudflare for SaaS custom hostname so the edge issues its certificate and serves it:
--
--   edge_hostname_id  Cloudflare's custom hostname id (null = not registered: the edge isn't
--                     configured in this environment, or the domain isn't verified yet)
--   edge_status       pending (certificate being issued) | active (live) | failed
ALTER TABLE custom_domains
  ADD COLUMN edge_hostname_id text,
  ADD COLUMN edge_status text CHECK (edge_status IN ('pending', 'active', 'failed'));

-- Host → tenant lookup before sign-in (domains.ts `tenantOfHost`): read-only, verified rows only,
-- and only inside a transaction that set the bypass clause. Nothing can be written through it.
CREATE POLICY custom_domains_host_lookup ON custom_domains FOR SELECT
  USING (current_setting('app.bypass_rls', true) = 'on' AND status = 'verified');
