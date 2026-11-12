-- facilities: recurring hires and refundable deposits (row 2.34).
--
-- A hire series is a weekly rule; each occurrence is an ordinary facility_bookings row carrying
-- series_id, so the conflict engine, occupancy events and cancellation work per occurrence.
-- A deposit is a fixed amount taken with the hire (on the first occurrence of a series), charged
-- as a second line of the hire's commerce order and released or kept after the hire ended.

CREATE TABLE facility_hire_series (
  id                uuid PRIMARY KEY,              -- fhs_…
  tenant_id         uuid NOT NULL,
  scope_id          uuid NOT NULL,
  scope_path        ltree NOT NULL,
  resource_id       uuid NOT NULL,
  title             text NOT NULL,
  status            text NOT NULL,                 -- active | cancelled
  rule              jsonb NOT NULL,                -- weekdays, from, to, firstDate, lastDate, everyWeeks
  headcount         int NOT NULL,
  customer_kind     text NOT NULL,                 -- member | external
  customer_user_id  uuid NULL,                     -- member hires
  customer_name     text NOT NULL,                 -- PII for external hirers
  customer_email    text NULL,                     -- PII (external hirers only)
  customer_phone    text NULL,                     -- PII (external hirers only)
  deposit_minor     int NOT NULL,                  -- integer minor units; 0 = none
  currency          text NULL,                     -- of the quotes and the deposit
  skipped_dates     jsonb NOT NULL,                -- local dates left out when it was made (clashes)
  created_by        uuid NOT NULL,
  created_at        timestamptz NOT NULL,
  cancelled_at      timestamptz NULL,
  cancel_reason     text NULL,
  version           int NOT NULL
);
CREATE INDEX facility_hire_series_customer_idx ON facility_hire_series (customer_user_id);

-- facility_hire_series: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS facility_hire_series_tenant_idx ON facility_hire_series (tenant_id);
CREATE INDEX IF NOT EXISTS facility_hire_series_scope_path_gist ON facility_hire_series USING GIST (scope_path);
ALTER TABLE facility_hire_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE facility_hire_series FORCE ROW LEVEL SECURITY;
CREATE POLICY facility_hire_series_tenant_isolation ON facility_hire_series
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY facility_hire_series_migration_bypass ON facility_hire_series
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE facility_bookings
  ADD COLUMN series_id          uuid NULL,                       -- fhs_… (an occurrence)
  ADD COLUMN deposit_minor      int NOT NULL DEFAULT 0,          -- integer minor units; 0 = none
  ADD COLUMN deposit_status     text NOT NULL DEFAULT 'none',    -- none | pending | held | released | kept
  ADD COLUMN deposit_settled_at timestamptz NULL,
  ADD COLUMN deposit_settled_by uuid NULL,
  ADD COLUMN deposit_note       text NULL;                       -- why it was kept (the hirer sees it)
CREATE INDEX facility_bookings_series_idx ON facility_bookings (series_id);
