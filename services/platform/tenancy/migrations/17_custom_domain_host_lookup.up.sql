-- Custom domains: the public "which workspace is this hostname?" lookup (console boot on a
-- custom domain, tenancy `workspaceByHost`). A visitor has no tenant, so the tenant policy hides
-- every row from the lookup. This SELECT-only policy exposes exactly one row: the *verified*
-- hostname equal to `app.lookup_host`, a transaction-local setting only that endpoint sets
-- (from a normalised hostname the visitor typed into the address bar). No other row, no write.
CREATE POLICY custom_domains_host_lookup ON custom_domains FOR SELECT
  USING (
    status = 'verified'
    AND hostname = NULLIF(current_setting('app.lookup_host', true), '')
  );
