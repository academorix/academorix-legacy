-- Self-serve sign-up: where an academy is based and what it starts in, and its Academorix plan.

-- tenants is the global registry (no RLS). Both columns are null for academies we provisioned.
ALTER TABLE tenants ADD COLUMN country text NULL;          -- ISO 3166-1 alpha-2 (AE, SA, BH, KW, OM, QA)
ALTER TABLE tenants ADD COLUMN default_locale text NULL;   -- en | ar — the academy's starting language

-- The academy's Academorix plan (what the academy pays us — not a family's membership plan).
-- One row per tenant; no row = provisioned by us (sales / demo): no plan limits apply.
-- Tenant-owned: RLS ENABLE + FORCE, so it is read inside withTenant like any tenant data.
CREATE TABLE tenant_plans (
  tenant_id  uuid PRIMARY KEY,                    -- one plan per academy
  plan       text NOT NULL,                       -- free | starter | pro | business | enterprise (@academorix/domain ACADEMY_PLANS)
  source     text NOT NULL,                       -- self_serve | sales — how the academy got it
  started_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
ALTER TABLE tenant_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_plans_tenant_isolation ON tenant_plans
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY tenant_plans_migration_bypass ON tenant_plans
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
