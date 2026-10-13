-- frontdesk: desk arrivals, visitor log, day-pass venues + passes, the approvals inbox
-- (read model), open invoices per payer (read model), desk settings.
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db tenantTableSql).

CREATE TABLE desk_arrivals (
  id                 uuid PRIMARY KEY,               -- dar_…
  tenant_id          uuid NOT NULL,
  event_id           text NOT NULL,                  -- scheduling session (evt_…)
  scope_path         text NOT NULL,                  -- the session's team node
  athlete_id         uuid NOT NULL,
  stage              text NOT NULL,                  -- arrived | checked_in
  recorded_by        uuid NOT NULL,
  recorded_by_name   text NOT NULL,
  recorded_at        timestamptz NOT NULL
);
CREATE UNIQUE INDEX desk_arrivals_once ON desk_arrivals (event_id, athlete_id, stage);

CREATE TABLE visitors (
  id                 uuid PRIMARY KEY,               -- vis_…
  tenant_id          uuid NOT NULL,
  name               text NOT NULL,                  -- PII: display name only; redacted after 30 days
  company            text NULL,                      -- cleared on redaction
  purpose            text NOT NULL,
  host_name          text NOT NULL,
  host_user_id       text NULL,
  badge              text NOT NULL,                  -- V-001 …
  area               text NOT NULL,
  near_minors        boolean NOT NULL,               -- needs an escort
  escort_user_id     text NULL,
  escort_name        text NULL,
  in_at              timestamptz NOT NULL,
  out_at             timestamptz NULL,
  checked_in_by      uuid NOT NULL,
  checked_in_by_name text NOT NULL,
  redacted_at        timestamptz NULL
);
CREATE INDEX visitors_in_idx ON visitors (tenant_id, in_at);
CREATE INDEX visitors_retention_idx ON visitors (out_at) WHERE redacted_at IS NULL;

CREATE TABLE day_pass_venues (
  id                      uuid PRIMARY KEY,          -- dpv_…
  tenant_id               uuid NOT NULL,
  branch_scope_id         uuid NOT NULL,
  branch_path             text NOT NULL,
  branch_name             text NOT NULL,
  name                    text NOT NULL,
  daily_capacity          int NOT NULL,
  price_minor             int NOT NULL,              -- integer minor units
  currency                text NOT NULL,
  min_unaccompanied_age   int NOT NULL,
  active                  boolean NOT NULL,
  created_at              timestamptz NOT NULL
);

CREATE TABLE day_passes (
  id              uuid PRIMARY KEY,                  -- dps_…
  tenant_id       uuid NOT NULL,
  venue_id        uuid NOT NULL,
  valid_on        text NOT NULL,                     -- YYYY-MM-DD (academy time)
  holder_name     text NOT NULL,                     -- PII: display name only
  order_id        text NOT NULL,                     -- commerce order
  order_number    text NULL,
  status          text NOT NULL,                     -- valid | used | void
  sold_at         timestamptz NOT NULL,
  sold_by         uuid NOT NULL,
  sold_by_name    text NOT NULL,
  used_at         timestamptz NULL
);
CREATE INDEX day_passes_day_idx ON day_passes (venue_id, valid_on);

CREATE TABLE approvals (
  id                 text PRIMARY KEY,               -- <kind>:<source id>
  tenant_id          uuid NOT NULL,
  kind               text NOT NULL,                  -- refund | transfer | document | playing_up | discount | leave
  source_id          text NOT NULL,
  origin             text NOT NULL,                  -- event | desk
  scope_path         text NULL,
  status             text NOT NULL,                  -- pending | closed
  title              text NOT NULL,                  -- may name an athlete (PII)
  summary            text NOT NULL,
  requested_by       text NULL,
  requested_by_name  text NOT NULL,
  requested_at       timestamptz NOT NULL,
  amount             jsonb NULL,
  athlete            jsonb NULL,                     -- { id, name }
  href               text NOT NULL,
  priority           text NOT NULL,
  payload            jsonb NOT NULL,                 -- kind-specific ids (team, dates …)
  decided_by         text NULL,
  decided_at         timestamptz NULL,
  note               text NULL,
  updated_at         timestamptz NOT NULL
);
CREATE INDEX approvals_pending_idx ON approvals (tenant_id, status);

CREATE TABLE desk_invoices (
  invoice_id        text PRIMARY KEY,
  tenant_id         uuid NOT NULL,
  payer_user_id     text NOT NULL,
  amount_due_minor  int NOT NULL,
  currency          text NOT NULL,
  open              boolean NOT NULL,
  updated_at        timestamptz NOT NULL
);
CREATE INDEX desk_invoices_payer_idx ON desk_invoices (payer_user_id) WHERE open;

CREATE TABLE desk_settings (
  tenant_id               uuid PRIMARY KEY,
  walk_in_payer_user_id   uuid NOT NULL,
  updated_at              timestamptz NOT NULL
);

-- Global by design: tenant ids the redaction cron visits. No PII.
CREATE TABLE desk_tenants (
  tenant_id   text PRIMARY KEY                      -- public id (ten_…)
);

-- desk_arrivals: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS desk_arrivals_tenant_idx ON desk_arrivals (tenant_id);
ALTER TABLE desk_arrivals ENABLE ROW LEVEL SECURITY;
ALTER TABLE desk_arrivals FORCE ROW LEVEL SECURITY;
CREATE POLICY desk_arrivals_tenant_isolation ON desk_arrivals
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY desk_arrivals_migration_bypass ON desk_arrivals
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- visitors: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS visitors_tenant_idx ON visitors (tenant_id);
ALTER TABLE visitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE visitors FORCE ROW LEVEL SECURITY;
CREATE POLICY visitors_tenant_isolation ON visitors
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY visitors_migration_bypass ON visitors
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- day_pass_venues: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS day_pass_venues_tenant_idx ON day_pass_venues (tenant_id);
ALTER TABLE day_pass_venues ENABLE ROW LEVEL SECURITY;
ALTER TABLE day_pass_venues FORCE ROW LEVEL SECURITY;
CREATE POLICY day_pass_venues_tenant_isolation ON day_pass_venues
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY day_pass_venues_migration_bypass ON day_pass_venues
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- day_passes: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS day_passes_tenant_idx ON day_passes (tenant_id);
ALTER TABLE day_passes ENABLE ROW LEVEL SECURITY;
ALTER TABLE day_passes FORCE ROW LEVEL SECURITY;
CREATE POLICY day_passes_tenant_isolation ON day_passes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY day_passes_migration_bypass ON day_passes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- approvals: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS approvals_tenant_idx ON approvals (tenant_id);
ALTER TABLE approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE approvals FORCE ROW LEVEL SECURITY;
CREATE POLICY approvals_tenant_isolation ON approvals
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY approvals_migration_bypass ON approvals
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- desk_invoices: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS desk_invoices_tenant_idx ON desk_invoices (tenant_id);
ALTER TABLE desk_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE desk_invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY desk_invoices_tenant_isolation ON desk_invoices
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY desk_invoices_migration_bypass ON desk_invoices
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- desk_settings: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS desk_settings_tenant_idx ON desk_settings (tenant_id);
ALTER TABLE desk_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE desk_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY desk_settings_tenant_isolation ON desk_settings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY desk_settings_migration_bypass ON desk_settings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

