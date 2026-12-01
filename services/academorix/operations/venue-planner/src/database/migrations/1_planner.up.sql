-- planner (Planner by Academorix): plans for a new venue or a change to one, as drafts.
--
-- A plan holds places, sizes, assumptions and totals; never a child's name or a family's data
-- (PLANNER-BRIEF rule 7). The plot, the assumptions and the evidence of demand are documents
-- validated by the pure engine in @academorix/venue-geometry (planner/) and by this service before they are
-- stored; money inside them is integer minor units.
--
-- plans: one row per plan, with an optimistic `version`. `venue_id` is the live venue (a scheduling
--   resource of kind venue) the plan changes, or NULL for a new venue. `status`: draft, opened (the
--   plan became a live venue, set by a later step) or archived.
-- plan_options: the layout options A, B and C of a plan (at most one each), with their spaces.
--
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db tenantTableSql).
-- No global tables.

CREATE TABLE plans (
  id           uuid PRIMARY KEY,                  -- vpl_…
  tenant_id    uuid NOT NULL,
  venue_id     uuid NULL,                         -- res_… the live venue this plan changes; NULL = a new venue
  name         text NOT NULL,                     -- the academy's words for the plan (no person)
  status       text NOT NULL CHECK (status IN ('draft', 'opened', 'archived')),
  plot         jsonb NOT NULL,                    -- PlanPlot: w, d (metres), bearingDeg
  assumptions  jsonb NOT NULL,                    -- Partial<Assumptions>: the academy's own figures
  evidence     jsonb NOT NULL,                    -- DemandEvidence: counts the person typed or confirmed
  created_by   uuid NOT NULL,                     -- usr_…
  updated_by   uuid NOT NULL,                     -- usr_…
  created_at   timestamptz NOT NULL,
  updated_at   timestamptz NOT NULL,
  version      int NOT NULL                       -- optimistic lock
);
CREATE INDEX plans_venue_idx ON plans (tenant_id, venue_id);
CREATE INDEX plans_status_idx ON plans (tenant_id, status, updated_at DESC);

CREATE TABLE plan_options (
  id         uuid PRIMARY KEY,                    -- vpo_…
  plan_id    uuid NOT NULL REFERENCES plans (id) ON DELETE CASCADE,
  tenant_id  uuid NOT NULL,
  key        text NOT NULL CHECK (key IN ('A', 'B', 'C')),
  label      text NOT NULL,
  spaces     jsonb NOT NULL                       -- PlannedSpace[]: kind, name, w, d, parts
);
CREATE UNIQUE INDEX plan_options_plan_key ON plan_options (plan_id, key);

-- plans: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS plans_tenant_idx ON plans (tenant_id);
ALTER TABLE plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE plans FORCE ROW LEVEL SECURITY;
CREATE POLICY plans_tenant_isolation ON plans
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY plans_migration_bypass ON plans
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- plan_options: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS plan_options_tenant_idx ON plan_options (tenant_id);
ALTER TABLE plan_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_options FORCE ROW LEVEL SECURITY;
CREATE POLICY plan_options_tenant_isolation ON plan_options
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY plan_options_migration_bypass ON plan_options
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
