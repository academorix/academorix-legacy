-- The organisation hub page (sites revamp, board SiteOrgHub; tenancy/org-site-hub.ts). One row
-- per organisation that ever saved its hub: the address label, whether it is published, and the
-- academies (tenant ids) it lists. Ids, a label and times only; the page's words and facts come
-- from each academy's own published website at read time.
--
-- Account-owned like business_entities: visible from every academy of the same organisation
-- (the settings endpoints read and write it acting in one academy of the organisation, after the
-- caller's organisation role is checked); a write must come from an academy of that organisation
-- and stamps that academy in `tenant_id`.
--
-- Public lookup (marketing's /sites/resolve, through tenancy's internal orgHubForHost): a
-- transaction that sets `app.hub_lookup` may read published rows only, by address. The address of
-- a published hub is public by nature (it is the page's host). The query filters `enabled` too.

CREATE TABLE org_site_hubs (
  account_id   uuid PRIMARY KEY,                 -- the organisation (acc_…)
  tenant_id    uuid NOT NULL,                    -- the academy the last save acted in (ten_…)
  slug         text NOT NULL,                    -- `<slug>.<sites apex>`; shares the workspace namespace
  enabled      boolean NOT NULL DEFAULT false,
  academy_ids  uuid[] NOT NULL DEFAULT '{}',     -- listed academies (ten_…), in order
  published_at timestamptz NULL,                 -- first switched on (kept when switched off)
  updated_by   text NOT NULL,                    -- usr_… of the last save
  updated_at   timestamptz NOT NULL,
  CONSTRAINT org_site_hubs_slug_lower CHECK (slug = lower(slug))
);
CREATE UNIQUE INDEX org_site_hubs_slug_idx ON org_site_hubs (slug);
CREATE INDEX org_site_hubs_tenant_idx ON org_site_hubs (tenant_id);
ALTER TABLE org_site_hubs ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_site_hubs FORCE ROW LEVEL SECURITY;
CREATE POLICY org_site_hubs_account_isolation ON org_site_hubs
  USING (account_id = (SELECT t.account_id FROM tenants t
                       WHERE t.id = NULLIF(current_setting('app.tenant_id', true), '')::uuid))
  WITH CHECK (account_id = (SELECT t.account_id FROM tenants t
                            WHERE t.id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
              AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY org_site_hubs_published_lookup ON org_site_hubs FOR SELECT
  USING (enabled AND current_setting('app.hub_lookup', true) = 'on');
CREATE POLICY org_site_hubs_migration_bypass ON org_site_hubs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
