-- facilities: profiles (hours, pricing, public rules), blocks, bookings, settings.
-- A facility IS a scheduling resource (res_…); rows sit on the resource's branch node.
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db tenantTableSql).

CREATE EXTENSION IF NOT EXISTS ltree;

CREATE TABLE facility_profiles (
  resource_id     uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL,
  scope_id        uuid NOT NULL,                   -- the branch node
  scope_path      ltree NOT NULL,
  opening_hours   jsonb NULL,                      -- WeeklyHours; null inherits from the parent
  pricing         jsonb NULL,                      -- FacilityPricing (integer minor units); null inherits
  public_booking  jsonb NOT NULL,                  -- PublicBookingRules (the space's own)
  notes           text NULL,
  version         int NOT NULL,                    -- optimistic lock
  updated_at      timestamptz NOT NULL
);

CREATE TABLE facility_blocks (
  id           uuid PRIMARY KEY,                   -- fbl_…
  tenant_id    uuid NOT NULL,
  scope_id     uuid NOT NULL,
  scope_path   ltree NOT NULL,
  resource_id  uuid NOT NULL,
  kind         text NOT NULL,                      -- blackout | maintenance
  reason       text NOT NULL,
  starts_at    timestamptz NOT NULL,
  ends_at      timestamptz NOT NULL,
  created_by   uuid NOT NULL,
  created_at   timestamptz NOT NULL,
  removed_at   timestamptz NULL                    -- reopened (kept for history)
);
CREATE INDEX facility_blocks_time_idx ON facility_blocks (tenant_id, starts_at);

CREATE TABLE facility_bookings (
  id                uuid PRIMARY KEY,              -- fbk_…
  tenant_id         uuid NOT NULL,
  scope_id          uuid NOT NULL,
  scope_path        ltree NOT NULL,
  resource_id       uuid NOT NULL,
  kind              text NOT NULL,                 -- hold | hire
  status            text NOT NULL,                 -- held | pending_payment | confirmed | cancelled
  title             text NOT NULL,
  starts_at         timestamptz NOT NULL,
  ends_at           timestamptz NOT NULL,
  headcount         int NOT NULL,
  customer_kind     text NOT NULL,                 -- internal | member | external
  customer_user_id  uuid NULL,                     -- member hires
  customer_name     text NOT NULL,                 -- PII for external hirers
  customer_email    text NULL,                     -- PII (external hirers only)
  customer_phone    text NULL,                     -- PII (external hirers only)
  quote             jsonb NULL,                    -- the price when booked; never rewritten
  order_id          text NULL,                     -- commerce order (member hires)
  order_number      text NULL,
  order_paid        boolean NOT NULL,
  source            text NOT NULL,                 -- console | family
  created_by        uuid NOT NULL,
  created_at        timestamptz NOT NULL,
  cancelled_at      timestamptz NULL,
  cancel_reason     text NULL,
  version           int NOT NULL
);
CREATE INDEX facility_bookings_time_idx ON facility_bookings (tenant_id, starts_at);
CREATE INDEX facility_bookings_customer_idx ON facility_bookings (customer_user_id);

CREATE TABLE facility_settings (
  tenant_id               uuid PRIMARY KEY,
  public_booking_enabled  boolean NOT NULL,
  currency                text NOT NULL,           -- ISO 4217; prices must use it
  version                 int NOT NULL,
  updated_at              timestamptz NOT NULL
);

-- facility_profiles: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS facility_profiles_tenant_idx ON facility_profiles (tenant_id);
CREATE INDEX IF NOT EXISTS facility_profiles_scope_path_gist ON facility_profiles USING GIST (scope_path);
ALTER TABLE facility_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE facility_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY facility_profiles_tenant_isolation ON facility_profiles
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY facility_profiles_migration_bypass ON facility_profiles
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- facility_blocks: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS facility_blocks_tenant_idx ON facility_blocks (tenant_id);
CREATE INDEX IF NOT EXISTS facility_blocks_scope_path_gist ON facility_blocks USING GIST (scope_path);
ALTER TABLE facility_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE facility_blocks FORCE ROW LEVEL SECURITY;
CREATE POLICY facility_blocks_tenant_isolation ON facility_blocks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY facility_blocks_migration_bypass ON facility_blocks
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- facility_bookings: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS facility_bookings_tenant_idx ON facility_bookings (tenant_id);
CREATE INDEX IF NOT EXISTS facility_bookings_scope_path_gist ON facility_bookings USING GIST (scope_path);
ALTER TABLE facility_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE facility_bookings FORCE ROW LEVEL SECURITY;
CREATE POLICY facility_bookings_tenant_isolation ON facility_bookings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY facility_bookings_migration_bypass ON facility_bookings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- facility_settings: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS facility_settings_tenant_idx ON facility_settings (tenant_id);
ALTER TABLE facility_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE facility_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY facility_settings_tenant_isolation ON facility_settings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY facility_settings_migration_bypass ON facility_settings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

