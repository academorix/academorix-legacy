-- marketing automations (TASKLIST S.2 / U.6): when someone joins a saved audience, wait
-- `delay_days`, then send the automation's message once per person × channel through the same
-- `sends` pipeline as campaigns (consent, CRM blocker, quiet hours and the frequency cap apply).
-- A send of an automation has `sends.campaign_id` = the automation id and
-- `sends.occurrence` = 'automation' (UNIQUE: one message per person × channel, ever).
-- Tenant isolation: tenant_id, RLS ENABLE + FORCE and a policy on app.tenant_id
-- (template: @academorix/db tenantTableSql).
-- PII: user ids only (enrolments); the content is the academy's own words (allow-listed fields).

CREATE TABLE automations (
  id           uuid PRIMARY KEY,                  -- mat_…
  tenant_id    uuid NOT NULL,
  name         text NOT NULL,
  audience_id  uuid NOT NULL,                     -- a saved audience (filters, ids and enums only)
  channels     text[] NOT NULL,
  content      jsonb NOT NULL,                    -- MarketingContent
  delay_days   int NOT NULL,                      -- 0–90
  status       text NOT NULL,                     -- draft | active | paused | archived
  seeded_at    timestamptz NULL,                  -- when the audience's existing members were recorded
  evaluated_at timestamptz NULL,                  -- last look for people who joined
  created_by   uuid NOT NULL,
  updated_by   uuid NOT NULL,
  created_at   timestamptz NOT NULL,
  updated_at   timestamptz NOT NULL
);
CREATE INDEX automations_status_idx ON automations (tenant_id, status);

-- One row per automation × person, ever: `existing` (in the audience before it was switched
-- on — never messaged), `waiting` (joined; due at `due_at`), `sent` or `skipped` (nobody
-- reachable at the due time: no consent, blocker or no address).
CREATE TABLE automation_enrolments (
  tenant_id     uuid NOT NULL,
  automation_id uuid NOT NULL,
  user_id       uuid NOT NULL,
  state         text NOT NULL,                    -- existing | waiting | sent | skipped
  enrolled_at   timestamptz NOT NULL,
  due_at        timestamptz NOT NULL,
  PRIMARY KEY (automation_id, user_id)
);
CREATE INDEX automation_enrolments_due_idx ON automation_enrolments (tenant_id, state, due_at);

-- automations: RLS (tenantTableSql)
ALTER TABLE automations ENABLE ROW LEVEL SECURITY;
ALTER TABLE automations FORCE ROW LEVEL SECURITY;
CREATE POLICY automations_tenant_isolation ON automations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY automations_migration_bypass ON automations
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- automation_enrolments: RLS (tenantTableSql)
ALTER TABLE automation_enrolments ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_enrolments FORCE ROW LEVEL SECURITY;
CREATE POLICY automation_enrolments_tenant_isolation ON automation_enrolments
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY automation_enrolments_migration_bypass ON automation_enrolments
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
