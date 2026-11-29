-- workforce: staff phone binding (ACA-1341, W5). Tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass).
--
-- workforce_devices: one phone a staff member asked to bind to their account, and what a manager decided. The phone keeps a key in
-- its secure chip; the server keeps only the PUBLIC half (`public_key`, base64url) and a short fingerprint of it. No biometric
-- value, no device id, no advertising id: a label the person typed ("Lina's iPhone") and the platform word.
--
--   status   requested -> active | rejected   (a manager decides; a person never approves their own)
--            active -> revoked | replaced     (revoked: lost phone, leaver; replaced: a new phone was approved)
--   One ACTIVE phone per person, and one open request per person (partial unique indexes). A key already in use (requested or
--   active) in the academy cannot be bound to a second account.

CREATE TABLE workforce_devices (
  id              uuid PRIMARY KEY,                 -- wdv_…
  tenant_id       uuid NOT NULL,
  staff_id        uuid NOT NULL,                    -- usr_…
  label           text NOT NULL,
  platform        text NOT NULL,
  public_key      text NOT NULL,                    -- the public half only
  fingerprint     text NOT NULL,                    -- first 16 hex of the key's SHA-256, shown to the manager
  status          text NOT NULL DEFAULT 'requested',
  requested_at    timestamptz NOT NULL,
  decided_by      uuid NULL,                        -- usr_…, the manager who approved, rejected or revoked
  decided_at      timestamptz NULL,
  decision_note   text NULL,                        -- the manager's words (a rejection or revoke reason)
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL,
  CONSTRAINT workforce_devices_platform_chk CHECK (platform IN ('ios', 'android')),
  CONSTRAINT workforce_devices_status_chk
    CHECK (status IN ('requested', 'active', 'rejected', 'revoked', 'replaced')),
  CONSTRAINT workforce_devices_label_chk CHECK (char_length(label) BETWEEN 1 AND 60)
);
CREATE INDEX workforce_devices_tenant_idx ON workforce_devices (tenant_id);
CREATE INDEX workforce_devices_tenant_staff_idx ON workforce_devices (tenant_id, staff_id);
CREATE UNIQUE INDEX workforce_devices_one_active_uq
  ON workforce_devices (tenant_id, staff_id) WHERE status = 'active';
CREATE UNIQUE INDEX workforce_devices_one_open_uq
  ON workforce_devices (tenant_id, staff_id) WHERE status = 'requested';
CREATE UNIQUE INDEX workforce_devices_key_in_use_uq
  ON workforce_devices (tenant_id, fingerprint) WHERE status IN ('requested', 'active');

ALTER TABLE workforce_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce_devices FORCE ROW LEVEL SECURITY;
CREATE POLICY workforce_devices_tenant_isolation ON workforce_devices
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY workforce_devices_migration_bypass ON workforce_devices
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Member account erasure must also find the academies that hold a phone of this person (same function as migrations 1 and 2, one more
-- union: tenant ids only, bypass on for this single statement and off before it returns).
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
    UNION SELECT tenant_id FROM workforce_tasks WHERE staff_id = uid OR done_by = uid
    UNION SELECT tenant_id FROM workforce_devices WHERE staff_id = uid OR decided_by = uid
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;
