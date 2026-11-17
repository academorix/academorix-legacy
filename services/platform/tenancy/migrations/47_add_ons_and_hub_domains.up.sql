-- Add-ons an academy has, and an organisation hub on its own domain (sites revamp, 15 Nov 2026).
-- Number 46.
--
-- tenant_add_ons: which priced add-ons of the Apps marketplace (`ADD_ONS` in the domain's
-- pricing-catalogue.ts) an academy has, from when, and how it got them. One row per stretch: a
-- running add-on has `ended_at` NULL (at most one per add-on); ending it stamps `ended_at`, and a
-- later start is a new row, so "active since" is always the running stretch's start (the Website
-- editor's "Own domain add-on: active since 2 Nov 2026"). Ids, a source word and times only.
--   add_on        the catalogue id (`own_domain`, `branded_app`, …)
--   source        purchase (bought in Apps) | operator (a Platform Operator's grant, audited) |
--                 contract (an Enterprise order form) | trial
--   created_by    usr_… of the member or operator who started it; NULL for the billing system
--
-- custom_domains gains the purpose `hub`: an organisation's hub page on its own domain
-- (`org-site-hub-domains.ts`). The row is stored in the academy the hub acts in (RLS as every
-- domain) and names the organisation in `hub_account_id`; the verified-lookup policy of migration
-- 16 lets the public hub read find it by host, filtered to `purpose = 'hub'` in the query too.
CREATE TABLE tenant_add_ons (
  tenant_id     uuid NOT NULL,
  add_on        text NOT NULL CHECK (add_on ~ '^[a-z][a-z0-9_]{1,40}$'),
  source        text NOT NULL CHECK (source IN ('purchase', 'operator', 'contract', 'trial')),
  active_since  timestamptz NOT NULL,
  ended_at      timestamptz NULL,
  created_by    text NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, add_on, active_since),
  CHECK (ended_at IS NULL OR ended_at >= active_since)
);
CREATE UNIQUE INDEX tenant_add_ons_running ON tenant_add_ons (tenant_id, add_on) WHERE ended_at IS NULL;

ALTER TABLE tenant_add_ons ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_add_ons FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_add_ons_tenant_isolation ON tenant_add_ons
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY tenant_add_ons_migration_bypass ON tenant_add_ons
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE custom_domains DROP CONSTRAINT custom_domains_purpose_check;
ALTER TABLE custom_domains ADD CONSTRAINT custom_domains_purpose_check
  CHECK (purpose IN ('console', 'website', 'hub'));
ALTER TABLE custom_domains ADD COLUMN hub_account_id uuid NULL;
ALTER TABLE custom_domains ADD CONSTRAINT custom_domains_hub_account_check
  CHECK ((purpose = 'hub') = (hub_account_id IS NOT NULL));
CREATE INDEX custom_domains_hub_account_idx ON custom_domains (hub_account_id)
  WHERE hub_account_id IS NOT NULL;
