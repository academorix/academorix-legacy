-- facilities: venue income, slice 2 (wave 6; docs/plans/venue-income-backend-2026-11-17.md), behind the flag
-- facilities.hireIncome (off everywhere: every endpoint answers not_found and nothing is stored).
--
-- hire_terms: the terms of a space for hire, one row per space. No row = the space is not for hire.
-- hire_extras: the academy's catalogue of extras (lights, equipment, a person, a room), priced in the academy's
-- currency in integer minor units; `space_ids` names the spaces (resource public ids) an extra is offered on,
-- an empty array = every space for hire.
--
-- New tables only. No hirer data here: names and emails arrive with quotes (slice 3).

CREATE TABLE hire_terms (
  resource_id    uuid PRIMARY KEY,               -- the scheduling resource (res_…) of the space for hire
  tenant_id      uuid NOT NULL,
  scope_id       uuid NOT NULL,                  -- the space's branch node
  scope_path     ltree NOT NULL,
  ending         text NOT NULL,                  -- book_pay | quote | contact
  min_minutes    int NOT NULL,                   -- the shortest hire, quarter hours
  max_minutes    int,                            -- the longest hire, quarter hours; null = the general limit of a day
  lead_min_hours int NOT NULL,                   -- bookable from this many hours ahead
  lead_max_days  int NOT NULL,                   -- ... to this many days ahead
  version        int NOT NULL,                   -- optimistic lock
  updated_by     uuid NOT NULL,
  updated_at     timestamptz NOT NULL,
  CONSTRAINT hire_terms_ending_check CHECK (ending IN ('book_pay', 'quote', 'contact')),
  CONSTRAINT hire_terms_min_minutes_check CHECK (min_minutes >= 15 AND min_minutes % 15 = 0 AND min_minutes <= 1440),
  CONSTRAINT hire_terms_max_minutes_check CHECK (max_minutes IS NULL OR (max_minutes >= min_minutes AND max_minutes % 15 = 0 AND max_minutes <= 1440)),
  CONSTRAINT hire_terms_lead_min_hours_check CHECK (lead_min_hours >= 0 AND lead_min_hours <= 8784),
  CONSTRAINT hire_terms_lead_max_days_check CHECK (lead_max_days BETWEEN 1 AND 366),
  CONSTRAINT hire_terms_version_check CHECK (version >= 1)
);

CREATE TABLE hire_extras (
  id          uuid PRIMARY KEY,                  -- fhx_…
  tenant_id   uuid NOT NULL,
  scope_id    uuid NOT NULL,                     -- the branch node the extra was made under
  scope_path  ltree NOT NULL,
  name        text NOT NULL,
  kind        text NOT NULL,                     -- lights | equipment | person | room
  price_minor int NOT NULL,                      -- integer minor units per unit, never a float
  unit        text NOT NULL,                     -- hour | booking
  space_ids   jsonb NOT NULL,                -- resource public ids; empty = every space for hire
  active      boolean NOT NULL,
  version     int NOT NULL,                      -- optimistic lock
  created_by  uuid NOT NULL,
  updated_by  uuid NOT NULL,
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL,
  CONSTRAINT hire_extras_kind_check CHECK (kind IN ('lights', 'equipment', 'person', 'room')),
  CONSTRAINT hire_extras_unit_check CHECK (unit IN ('hour', 'booking')),
  CONSTRAINT hire_extras_price_check CHECK (price_minor >= 0 AND price_minor <= 10000000),
  CONSTRAINT hire_extras_space_ids_check CHECK (jsonb_typeof(space_ids) = 'array'),
  CONSTRAINT hire_extras_version_check CHECK (version >= 1)
);

-- hire_terms: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS hire_terms_tenant_idx ON hire_terms (tenant_id);
CREATE INDEX IF NOT EXISTS hire_terms_scope_path_gist ON hire_terms USING GIST (scope_path);
ALTER TABLE hire_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE hire_terms FORCE ROW LEVEL SECURITY;
CREATE POLICY hire_terms_tenant_isolation ON hire_terms
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY hire_terms_migration_bypass ON hire_terms
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- hire_extras: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS hire_extras_tenant_idx ON hire_extras (tenant_id);
CREATE INDEX IF NOT EXISTS hire_extras_scope_path_gist ON hire_extras USING GIST (scope_path);
ALTER TABLE hire_extras ENABLE ROW LEVEL SECURITY;
ALTER TABLE hire_extras FORCE ROW LEVEL SECURITY;
CREATE POLICY hire_extras_tenant_isolation ON hire_extras
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY hire_extras_migration_bypass ON hire_extras
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
