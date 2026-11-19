-- workforce: the duty rota, shift swaps and cover offers, availability, leave and clock events.
-- Every table is tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass).
-- A staff member is a user id (usr_…); a venue is a facilities venue id (res_…, no cross-service FK).
--
--   workforce_shifts          a duty shift (venue, role, start, end)
--   workforce_assignments     who is on a shift (one live assignment per staff member per shift)
--   workforce_swaps           a swap or an open cover offer, and its approval
--   workforce_availability    weekly and per-date windows a staff member can work
--   workforce_leave_requests  leave requests; used days are computed from approved rows
--   workforce_leave_balances  entitled days per staff member, year and kind
--   workforce_clock_events    append-only clock-in / clock-out events (no update, no delete)

CREATE TABLE workforce_shifts (
  id              uuid PRIMARY KEY,                 -- wsh_…
  tenant_id       uuid NOT NULL,
  venue_id        uuid NOT NULL,                    -- res_… (facilities venue)
  role            text NOT NULL,
  starts_at       timestamptz NOT NULL,
  ends_at         timestamptz NOT NULL,
  status          text NOT NULL DEFAULT 'open',
  off_site        boolean NOT NULL DEFAULT false,
  remote_allowed  boolean NOT NULL DEFAULT false,
  note            text NULL,
  created_by      uuid NOT NULL,                    -- usr_…
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL,
  version         integer NOT NULL DEFAULT 1,
  CONSTRAINT workforce_shifts_window_chk CHECK (ends_at > starts_at),
  CONSTRAINT workforce_shifts_status_chk CHECK (status IN ('open','assigned','cancelled'))
);
CREATE INDEX workforce_shifts_tenant_idx ON workforce_shifts (tenant_id);
CREATE INDEX workforce_shifts_tenant_starts_idx ON workforce_shifts (tenant_id, starts_at);
CREATE INDEX workforce_shifts_tenant_venue_idx ON workforce_shifts (tenant_id, venue_id, starts_at);

CREATE TABLE workforce_assignments (
  id              uuid PRIMARY KEY,                 -- wsa_…
  tenant_id       uuid NOT NULL,
  shift_id        uuid NOT NULL REFERENCES workforce_shifts (id) ON DELETE CASCADE,
  staff_id        uuid NULL,                        -- usr_…; cleared when the account is erased
  status          text NOT NULL DEFAULT 'assigned',
  assigned_by     uuid NULL,                        -- usr_…; cleared when the account is erased
  created_at      timestamptz NOT NULL,
  CONSTRAINT workforce_assignments_status_chk CHECK (status IN ('assigned','confirmed','released'))
);
CREATE UNIQUE INDEX workforce_assignments_live_uq
  ON workforce_assignments (tenant_id, shift_id, staff_id) WHERE status <> 'released';
CREATE INDEX workforce_assignments_tenant_idx ON workforce_assignments (tenant_id);
CREATE INDEX workforce_assignments_tenant_staff_idx ON workforce_assignments (tenant_id, staff_id);
CREATE INDEX workforce_assignments_tenant_shift_idx ON workforce_assignments (tenant_id, shift_id);

CREATE TABLE workforce_swaps (
  id                uuid PRIMARY KEY,               -- wsw_…
  tenant_id         uuid NOT NULL,
  shift_id          uuid NOT NULL REFERENCES workforce_shifts (id) ON DELETE CASCADE,
  from_staff_id     uuid NULL,                      -- usr_…, the asker; cleared on erasure
  to_staff_id       uuid NULL,                      -- usr_…, the named taker; null = open cover offer
  kind              text NOT NULL,
  offered_shift_id  uuid NULL REFERENCES workforce_shifts (id) ON DELETE SET NULL,
  state             text NOT NULL DEFAULT 'asked',
  reason            text NULL,
  responded_by      uuid NULL,                      -- usr_…
  responded_at      timestamptz NULL,
  decided_by        uuid NULL,                      -- usr_…
  decided_at        timestamptz NULL,
  decision_note     text NULL,
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  CONSTRAINT workforce_swaps_kind_chk CHECK (kind IN ('swap','cover')),
  CONSTRAINT workforce_swaps_state_chk
    CHECK (state IN ('asked','accepted','approved','declined','cancelled','rejected','expired'))
);
CREATE INDEX workforce_swaps_tenant_idx ON workforce_swaps (tenant_id);
CREATE INDEX workforce_swaps_tenant_staff_idx ON workforce_swaps (tenant_id, from_staff_id);
CREATE INDEX workforce_swaps_tenant_taker_idx ON workforce_swaps (tenant_id, to_staff_id);
CREATE INDEX workforce_swaps_tenant_shift_idx ON workforce_swaps (tenant_id, shift_id);
-- One live request (asked or accepted) per shift and kind: two askers racing can't both win.
CREATE UNIQUE INDEX workforce_swaps_live_uq
  ON workforce_swaps (tenant_id, shift_id, kind) WHERE state IN ('asked','accepted');

CREATE TABLE workforce_availability (
  id            uuid PRIMARY KEY,                   -- wav_…
  tenant_id     uuid NOT NULL,
  staff_id      uuid NULL,                          -- usr_…; cleared on erasure
  kind          text NOT NULL,
  weekday       smallint NULL,                      -- 0 (Sunday) to 6, for a weekly window
  on_date       date NULL,                          -- for a per-date window
  from_minute   smallint NOT NULL,
  to_minute     smallint NOT NULL,
  available     boolean NOT NULL,
  note          text NULL,
  created_at    timestamptz NOT NULL,
  updated_at    timestamptz NOT NULL,
  CONSTRAINT workforce_availability_kind_chk CHECK (kind IN ('weekly','date')),
  CONSTRAINT workforce_availability_weekday_chk CHECK (weekday IS NULL OR weekday BETWEEN 0 AND 6),
  CONSTRAINT workforce_availability_minutes_chk
    CHECK (from_minute >= 0 AND to_minute <= 1440 AND to_minute > from_minute),
  CONSTRAINT workforce_availability_shape_chk CHECK (
    (kind = 'weekly' AND weekday IS NOT NULL AND on_date IS NULL)
    OR (kind = 'date' AND on_date IS NOT NULL AND weekday IS NULL)
  )
);
CREATE INDEX workforce_availability_tenant_idx ON workforce_availability (tenant_id);
CREATE INDEX workforce_availability_tenant_staff_idx ON workforce_availability (tenant_id, staff_id);

CREATE TABLE workforce_leave_requests (
  id             uuid PRIMARY KEY,                  -- wlr_…
  tenant_id      uuid NOT NULL,
  staff_id       uuid NULL,                         -- usr_…; cleared on erasure
  kind           text NOT NULL,
  from_date      date NOT NULL,
  to_date        date NOT NULL,
  days           integer NOT NULL,                  -- whole working days the staff member states
  note           text NULL,                         -- personal: may say why (sick leave)
  state          text NOT NULL DEFAULT 'requested',
  decided_by     uuid NULL,                         -- usr_…
  decided_at     timestamptz NULL,
  decision_note  text NULL,
  created_at     timestamptz NOT NULL,
  updated_at     timestamptz NOT NULL,
  CONSTRAINT workforce_leave_kind_chk CHECK (kind IN ('annual','sick','unpaid','other')),
  CONSTRAINT workforce_leave_dates_chk CHECK (to_date >= from_date),
  CONSTRAINT workforce_leave_days_chk CHECK (days > 0),
  CONSTRAINT workforce_leave_state_chk
    CHECK (state IN ('requested','approved','declined','cancelled'))
);
CREATE INDEX workforce_leave_requests_tenant_idx ON workforce_leave_requests (tenant_id);
CREATE INDEX workforce_leave_requests_tenant_staff_idx ON workforce_leave_requests (tenant_id, staff_id);
CREATE INDEX workforce_leave_requests_tenant_from_idx ON workforce_leave_requests (tenant_id, from_date);

CREATE TABLE workforce_leave_balances (
  id            uuid PRIMARY KEY,                   -- wlb_…
  tenant_id     uuid NOT NULL,
  staff_id      uuid NULL,                          -- usr_…; cleared on erasure
  year          integer NOT NULL,
  kind          text NOT NULL,
  entitled_days integer NOT NULL,
  set_by        uuid NULL,                          -- usr_…
  created_at    timestamptz NOT NULL,
  updated_at    timestamptz NOT NULL,
  CONSTRAINT workforce_leave_balances_kind_chk CHECK (kind IN ('annual','sick','unpaid','other')),
  CONSTRAINT workforce_leave_balances_days_chk CHECK (entitled_days >= 0),
  CONSTRAINT workforce_leave_balances_uq UNIQUE (tenant_id, staff_id, year, kind)
);
CREATE INDEX workforce_leave_balances_tenant_idx ON workforce_leave_balances (tenant_id);
CREATE INDEX workforce_leave_balances_tenant_staff_idx ON workforce_leave_balances (tenant_id, staff_id);

-- Append-only: the app has no update or delete endpoint; an erased account's link is cleared
-- (staff_id, entered_by, distance, flags kept for the academy's record of hours).
CREATE TABLE workforce_clock_events (
  id               uuid PRIMARY KEY,                -- wck_…
  tenant_id        uuid NOT NULL,
  staff_id         uuid NULL,                       -- usr_…; cleared on erasure
  shift_id         uuid NULL REFERENCES workforce_shifts (id) ON DELETE SET NULL,
  kind             text NOT NULL,
  method           text NOT NULL,
  at               timestamptz NOT NULL,            -- server time accepted
  phone_seen_at    timestamptz NULL,                -- the time the phone says it saw (offline marker)
  recorded_offline boolean NOT NULL DEFAULT false,
  at_venue         boolean NULL,                    -- yes / no / null (no check possible)
  distance_m       integer NULL,                    -- metres from the venue pin; never a coordinate
  flags            text[] NOT NULL DEFAULT '{}',
  reason           text NULL,
  entered_by       uuid NULL,                       -- usr_…, the manager for method 'manager'
  proof            jsonb NOT NULL DEFAULT '{}',     -- empty for now (station / badge proof is W5)
  created_at       timestamptz NOT NULL,
  CONSTRAINT workforce_clock_kind_chk CHECK (kind IN ('in','out')),
  CONSTRAINT workforce_clock_method_chk CHECK (method IN ('own_phone','manager')),
  CONSTRAINT workforce_clock_distance_chk CHECK (distance_m IS NULL OR distance_m >= 0)
);
CREATE INDEX workforce_clock_events_tenant_idx ON workforce_clock_events (tenant_id);
CREATE INDEX workforce_clock_events_tenant_staff_idx ON workforce_clock_events (tenant_id, staff_id, at);
CREATE INDEX workforce_clock_events_tenant_shift_idx ON workforce_clock_events (tenant_id, shift_id);
CREATE INDEX workforce_clock_events_tenant_at_idx ON workforce_clock_events (tenant_id, at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'workforce_shifts',
    'workforce_assignments',
    'workforce_swaps',
    'workforce_availability',
    'workforce_leave_requests',
    'workforce_leave_balances',
    'workforce_clock_events'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t || '_tenant_isolation', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (current_setting('app.bypass_rls', true) = 'on')
      WITH CHECK (current_setting('app.bypass_rls', true) = 'on')$p$, t || '_migration_bypass', t);
  END LOOP;
END $$;

-- workforce: which academies hold records about one account (member account erasure).
--
-- `identity.account-erased` names a user, not an academy. Same pattern as people's
-- `people_tenants_of_user`: one function reads under the bypass policy for this single statement,
-- returns tenant ids ONLY (no row, no name, no value), and turns the bypass off before it
-- returns. The caller then enters each academy under its own RLS context (`withTenant`).
-- `SET search_path` is pinned: the function runs with the bypass on. Application code never sets
-- `app.bypass_rls`.
CREATE OR REPLACE FUNCTION workforce_tenants_of_user(uid uuid) RETURNS SETOF uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(DISTINCT t.tenant_id) INTO ids FROM (
    SELECT tenant_id FROM workforce_assignments WHERE staff_id = uid OR assigned_by = uid
    UNION SELECT tenant_id FROM workforce_swaps
           WHERE from_staff_id = uid OR to_staff_id = uid OR responded_by = uid OR decided_by = uid
    UNION SELECT tenant_id FROM workforce_availability WHERE staff_id = uid
    UNION SELECT tenant_id FROM workforce_leave_requests WHERE staff_id = uid OR decided_by = uid
    UNION SELECT tenant_id FROM workforce_leave_balances WHERE staff_id = uid OR set_by = uid
    UNION SELECT tenant_id FROM workforce_clock_events WHERE staff_id = uid OR entered_by = uid
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;
