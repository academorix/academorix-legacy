-- reports: read models fed by the owners' events (teams, athletes, enrollments, sessions,
-- register marks, invoices + collections, CRM leads, staff directory, settings) and the two
-- records reports owns: saved reports and their e-mail schedules.
-- Tenant isolation: RLS ENABLE + FORCE on every tenant table, policy on app.tenant_id
-- (template: @academorix/db tenantTableSql). `schedule_index` is global by design: the cron's
-- index of due schedules across tenants — ids and times only, no PII.

CREATE EXTENSION IF NOT EXISTS ltree;

CREATE TABLE rpt_teams (
  id               uuid PRIMARY KEY,               -- tea_…; the same UUID as the team's scope node
  tenant_id        uuid NOT NULL,
  scope_id         uuid NOT NULL,
  scope_path       ltree NOT NULL,                 -- limits a caller's reports to their grants
  name             text NOT NULL,
  sport_key        text NOT NULL,
  branch_scope_id  text NOT NULL,                  -- scp_… (branch filter)
  branch_name      text NOT NULL,
  capacity         int NOT NULL,                   -- squad capacity (occupancy)
  coaches          jsonb NOT NULL,                 -- { id, name, title }[], head coach first
  status           text NOT NULL,
  updated_at       timestamptz NOT NULL
);

CREATE TABLE rpt_athletes (
  id          uuid PRIMARY KEY,                    -- ath_…
  tenant_id   uuid NOT NULL,
  name        text NOT NULL,                       -- PII (report rows)
  photo_url   text NULL,
  updated_at  timestamptz NOT NULL
);

CREATE TABLE rpt_enrollments (
  id          uuid PRIMARY KEY,                    -- enr_…
  tenant_id   uuid NOT NULL,
  athlete_id  uuid NOT NULL,
  team_id     uuid NOT NULL,
  started_on  text NOT NULL,
  ended_on    text NULL,
  end_reason  text NULL,                           -- transfer ⇒ never churn
  updated_at  timestamptz NOT NULL
);

CREATE TABLE rpt_sessions (
  event_id    uuid PRIMARY KEY,                    -- evt_…
  tenant_id   uuid NOT NULL,
  team_id     uuid NOT NULL,
  title       text NOT NULL,
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL,
  status      text NOT NULL,                       -- scheduled | cancelled | completed
  venue       text NOT NULL,
  home_away   text NULL,                           -- away matches don't count for occupancy
  updated_at  timestamptz NOT NULL
);
CREATE INDEX rpt_sessions_time_idx ON rpt_sessions (tenant_id, starts_at);

CREATE TABLE rpt_marks (
  event_id    uuid NOT NULL,
  athlete_id  uuid NOT NULL,
  tenant_id   uuid NOT NULL,
  status      text NOT NULL,                       -- present | late | absent | excused
  rsvp        text NULL,                           -- the RSVP at submit time
  confirmed   boolean NOT NULL,                    -- register confirmed (locked)
  at          timestamptz NOT NULL,
  PRIMARY KEY (event_id, athlete_id)
);

CREATE TABLE rpt_invoices (
  invoice_id         uuid PRIMARY KEY,             -- inv_…
  tenant_id          uuid NOT NULL,
  number             text NOT NULL,
  payer_user_id      uuid NOT NULL,
  athlete_id         uuid NULL,
  currency           text NOT NULL,
  total_minor        int NOT NULL,                 -- integer minor units
  amount_due_minor   int NOT NULL,
  issued_at          timestamptz NOT NULL,
  due_on             text NOT NULL,
  status             text NOT NULL,                -- issued | partially_paid | paid | overdue | void
  updated_at         timestamptz NOT NULL
);

CREATE TABLE rpt_collections (
  dedupe_key    text PRIMARY KEY,                  -- tenant id + the invoice-changed event's key
  tenant_id     uuid NOT NULL,
  invoice_id    uuid NOT NULL,
  amount_minor  int NOT NULL,
  currency      text NOT NULL,
  at            timestamptz NOT NULL
);

CREATE TABLE rpt_leads (
  lead_id          uuid PRIMARY KEY,               -- led_…; no contact details
  tenant_id        uuid NOT NULL,
  stage            text NOT NULL,
  source           text NOT NULL,
  sport_key        text NULL,
  branch_scope_id  text NULL,
  trial_booked     boolean NOT NULL,
  registered       boolean NOT NULL,
  lost_reason      text NULL,
  created_at       timestamptz NOT NULL
);

CREATE TABLE rpt_people (
  user_id     uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  name        text NOT NULL,                       -- PII
  email       text NOT NULL,                       -- PII (digest recipients)
  updated_at  timestamptz NOT NULL
);

CREATE TABLE rpt_settings (
  tenant_id   uuid PRIMARY KEY,
  time_zone   text NOT NULL,
  currency    text NOT NULL,                       -- reporting currency
  updated_at  timestamptz NOT NULL
);

CREATE TABLE saved_reports (
  id              uuid PRIMARY KEY,                -- srp_…
  tenant_id       uuid NOT NULL,
  name            text NOT NULL,
  report_key      text NOT NULL,
  filters         jsonb NOT NULL,                  -- ReportFilters
  group_by        text NULL,
  owner_user_id   uuid NOT NULL,
  owner_name      text NOT NULL,
  shared          boolean NOT NULL,
  created_at      timestamptz NOT NULL
);

CREATE TABLE report_schedules (
  id                  uuid PRIMARY KEY,            -- rsc_…
  tenant_id           uuid NOT NULL,
  saved_report_id     uuid NOT NULL,
  cadence             text NOT NULL,               -- weekly | monthly
  weekday             int NOT NULL,
  day_of_month        int NOT NULL,
  hour                int NOT NULL,
  time_zone           text NOT NULL,
  recipient_user_ids  text[] NOT NULL DEFAULT '{}',
  attach_csv          boolean NOT NULL,
  active              boolean NOT NULL,
  created_by          uuid NOT NULL,
  last_run_at         timestamptz NULL,
  last_outcome        text NULL,
  next_run_at         timestamptz NULL
);

CREATE TABLE schedule_index (
  schedule_id  uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL,
  next_run_at  timestamptz NULL
);
CREATE INDEX schedule_index_due_idx ON schedule_index (next_run_at) WHERE next_run_at IS NOT NULL;

-- rpt_teams: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS rpt_teams_tenant_idx ON rpt_teams (tenant_id);
CREATE INDEX IF NOT EXISTS rpt_teams_scope_path_gist ON rpt_teams USING GIST (scope_path);
ALTER TABLE rpt_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE rpt_teams FORCE ROW LEVEL SECURITY;
CREATE POLICY rpt_teams_tenant_isolation ON rpt_teams
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY rpt_teams_migration_bypass ON rpt_teams
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- rpt_athletes: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS rpt_athletes_tenant_idx ON rpt_athletes (tenant_id);
ALTER TABLE rpt_athletes ENABLE ROW LEVEL SECURITY;
ALTER TABLE rpt_athletes FORCE ROW LEVEL SECURITY;
CREATE POLICY rpt_athletes_tenant_isolation ON rpt_athletes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY rpt_athletes_migration_bypass ON rpt_athletes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- rpt_enrollments: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS rpt_enrollments_tenant_idx ON rpt_enrollments (tenant_id);
ALTER TABLE rpt_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE rpt_enrollments FORCE ROW LEVEL SECURITY;
CREATE POLICY rpt_enrollments_tenant_isolation ON rpt_enrollments
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY rpt_enrollments_migration_bypass ON rpt_enrollments
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- rpt_sessions: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS rpt_sessions_tenant_idx ON rpt_sessions (tenant_id);
ALTER TABLE rpt_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE rpt_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY rpt_sessions_tenant_isolation ON rpt_sessions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY rpt_sessions_migration_bypass ON rpt_sessions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- rpt_marks: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS rpt_marks_tenant_idx ON rpt_marks (tenant_id);
ALTER TABLE rpt_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE rpt_marks FORCE ROW LEVEL SECURITY;
CREATE POLICY rpt_marks_tenant_isolation ON rpt_marks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY rpt_marks_migration_bypass ON rpt_marks
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- rpt_invoices: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS rpt_invoices_tenant_idx ON rpt_invoices (tenant_id);
ALTER TABLE rpt_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE rpt_invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY rpt_invoices_tenant_isolation ON rpt_invoices
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY rpt_invoices_migration_bypass ON rpt_invoices
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- rpt_collections: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS rpt_collections_tenant_idx ON rpt_collections (tenant_id);
ALTER TABLE rpt_collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE rpt_collections FORCE ROW LEVEL SECURITY;
CREATE POLICY rpt_collections_tenant_isolation ON rpt_collections
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY rpt_collections_migration_bypass ON rpt_collections
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- rpt_leads: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS rpt_leads_tenant_idx ON rpt_leads (tenant_id);
ALTER TABLE rpt_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE rpt_leads FORCE ROW LEVEL SECURITY;
CREATE POLICY rpt_leads_tenant_isolation ON rpt_leads
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY rpt_leads_migration_bypass ON rpt_leads
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- rpt_people: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS rpt_people_tenant_idx ON rpt_people (tenant_id);
ALTER TABLE rpt_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE rpt_people FORCE ROW LEVEL SECURITY;
CREATE POLICY rpt_people_tenant_isolation ON rpt_people
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY rpt_people_migration_bypass ON rpt_people
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- rpt_settings: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS rpt_settings_tenant_idx ON rpt_settings (tenant_id);
ALTER TABLE rpt_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE rpt_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY rpt_settings_tenant_isolation ON rpt_settings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY rpt_settings_migration_bypass ON rpt_settings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- saved_reports: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS saved_reports_tenant_idx ON saved_reports (tenant_id);
ALTER TABLE saved_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY saved_reports_tenant_isolation ON saved_reports
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY saved_reports_migration_bypass ON saved_reports
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- report_schedules: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS report_schedules_tenant_idx ON report_schedules (tenant_id);
ALTER TABLE report_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_schedules FORCE ROW LEVEL SECURITY;
CREATE POLICY report_schedules_tenant_isolation ON report_schedules
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY report_schedules_migration_bypass ON report_schedules
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

