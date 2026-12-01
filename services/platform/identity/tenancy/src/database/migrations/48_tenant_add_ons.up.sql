-- Add-ons an academy has (P21, ACA-764; the store first written for the sites revamp, 15 Nov 2026).
-- Number 48.
--
-- tenant_add_ons: which priced add-ons of the Apps marketplace (`ADD_ONS` in the domain's
-- pricing-catalogue.ts) an academy has, from when, and how it got them. One row per stretch: a
-- running add-on has `ended_at` NULL or still ahead (at most one per add-on); ending it stamps
-- `ended_at`, and a later start is a new row, so "active since" is always the running stretch's
-- start. Ids, a source word and times only. The app gate (`services/platform/service-kit/app-gate.ts`,
-- `sourcesFromHoldings`) reads it for its purchase, trial and operator-grant seams.
--   add_on        the catalogue id (`own_domain`, `branded_app`, …)
--   source        purchase (bought in Apps) | operator (a Platform Operator's grant, audited) |
--                 contract (an Enterprise order form) | trial
--   created_by    usr_… of the member or operator who started it; NULL for the billing system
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
