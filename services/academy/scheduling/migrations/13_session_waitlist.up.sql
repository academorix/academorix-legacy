-- scheduling: session waitlists (spec 058 E.39). A family joins when a bookable session is full;
-- when a seat frees, the first in line gets an offer that holds the seat (and, when bookings are
-- funded, the family's units) until `offer_expires_at`. Booking the session accepts the offer; an
-- expired or declined offer moves to the next in line.
-- Tenant isolation: session_waitlist is tenant-owned (RLS ENABLE + FORCE, policy on
-- app.tenant_id; template: @academorix/db tenantTableSql) and sits on the session's team node.
-- No names: athlete and user ids only.

CREATE TABLE session_waitlist (
  id                 uuid PRIMARY KEY,                -- swl_…
  tenant_id          uuid NOT NULL,
  scope_id           uuid NOT NULL,
  scope_path         ltree NOT NULL,
  event_id           uuid NOT NULL,                   -- evt_…
  athlete_id         uuid NOT NULL,                   -- ath_…
  status             text NOT NULL CHECK (status IN ('waiting', 'offered', 'accepted', 'declined', 'expired', 'left')),
  joined_by          uuid NOT NULL,                   -- usr_… (the payer for a funded booking)
  payg_authorized    boolean NOT NULL DEFAULT false,
  idempotency_key    text NOT NULL,
  offer_expires_at   timestamptz NULL,
  held_booking_id    uuid NULL,                       -- sbk_… reserved for the offer's funding hold
  booking_id         uuid NULL,                       -- sbk_… once accepted
  created_at         timestamptz NOT NULL,
  updated_at         timestamptz NOT NULL,
  CONSTRAINT session_waitlist_offer CHECK (status <> 'offered' OR offer_expires_at IS NOT NULL)
);
CREATE UNIQUE INDEX session_waitlist_key_idx ON session_waitlist (tenant_id, idempotency_key);
-- One live place per athlete per session.
CREATE UNIQUE INDEX session_waitlist_live_idx ON session_waitlist (event_id, athlete_id)
  WHERE status IN ('waiting', 'offered');
CREATE INDEX session_waitlist_event_idx ON session_waitlist (event_id, status, created_at);

CREATE INDEX IF NOT EXISTS session_waitlist_tenant_idx ON session_waitlist (tenant_id);
CREATE INDEX IF NOT EXISTS session_waitlist_scope_path_gist ON session_waitlist USING GIST (scope_path);
ALTER TABLE session_waitlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_waitlist FORCE ROW LEVEL SECURITY;
CREATE POLICY session_waitlist_tenant_isolation ON session_waitlist
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY session_waitlist_migration_bypass ON session_waitlist
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
