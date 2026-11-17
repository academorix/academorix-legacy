-- The hub address shares the workspace namespace (ADR 0014; sites revamp, audit 16 Nov): an academy's
-- sign-up, its address change and provisioning must see an organisation hub's address, published or only
-- saved, which RLS hides from every other organisation. A transaction that sets `app.hub_slug_lookup`
-- may read hub rows by address for that one question ("is this address held?"; tenancy's `slugHeld`
-- selects the slug only). Nothing else sets it; the public lookup keeps its own published-only policy.

CREATE POLICY org_site_hubs_slug_lookup ON org_site_hubs FOR SELECT
  USING (current_setting('app.hub_slug_lookup', true) = 'on');
