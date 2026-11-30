-- Connector grants v2 (ACA-2716, AI surface plan §5): every role, area scopes, one academy per grant.
--
-- assistant_connector_grants keeps one row per consent a member gave an outside assistant in ONE
-- academy (tenant_id, from the session; RLS below is unchanged). This migration:
--
--   * widens the scopes to the area scopes: family.read, family.book, schedule.read,
--     attendance.write, people.read, finance.read, finance.remind, reports.read, drafts.write,
--     help.read. Paying, refunds, permissions, exports, mass messages and deletes are never scopes.
--     The two v1 scopes (billing.read, bookings.with_confirmation) stay valid, so the grants
--     guardians already gave migrate unchanged (they count as family.read / family.book).
--   * adds `kind`: 'family' (a guardian or an adult athlete, under `ai.connectors.consent`) or
--     'staff' (a scope that comes only through the staff side, under `ai.connectors.staff`: the flag
--     and the owner's academy switch). Every existing row is a guardian's, so it becomes 'family'.
--
-- No row is rewritten: existing grants keep their id, scopes, token hash, times and revocation.
--
-- assistant_connector_switches: the academy's own switch for staff grants (`ai.connectors.staff`,
-- owner-only, off by default: no row = off). One row per academy: on or off and when it last
-- changed. Who changed it is in the audit log only (`assistant.connectors_staff_changed`), so the
-- row holds no person. Erased with the academy.

ALTER TABLE assistant_connector_grants
  ADD COLUMN kind text NOT NULL DEFAULT 'family';

ALTER TABLE assistant_connector_grants
  ADD CONSTRAINT assistant_connector_grants_kind_chk CHECK (kind IN ('family', 'staff'));

ALTER TABLE assistant_connector_grants
  DROP CONSTRAINT assistant_connector_grants_scopes_chk;

ALTER TABLE assistant_connector_grants
  ADD CONSTRAINT assistant_connector_grants_scopes_chk CHECK (
    cardinality(scopes) >= 1
    AND scopes <@ ARRAY[
      'family.read', 'family.book', 'schedule.read', 'attendance.write', 'people.read',
      'finance.read', 'finance.remind', 'reports.read', 'drafts.write', 'help.read',
      'billing.read', 'bookings.with_confirmation'
    ]::text[]
  );

-- A staff grant never holds a v1 billing scope (those are a family's alone).
ALTER TABLE assistant_connector_grants
  ADD CONSTRAINT assistant_connector_grants_staff_scopes_chk CHECK (
    kind = 'family' OR NOT (scopes && ARRAY['billing.read', 'bookings.with_confirmation']::text[])
  );

CREATE INDEX assistant_connector_grants_kind_idx ON assistant_connector_grants (tenant_id, kind);

CREATE TABLE assistant_connector_switches (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  staff_on    boolean NOT NULL DEFAULT false,  -- staff may connect outside assistants
  changed_at  timestamptz NOT NULL
);
CREATE UNIQUE INDEX assistant_connector_switches_tenant_uidx ON assistant_connector_switches (tenant_id);

-- assistant_connector_switches: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_connector_switches_tenant_idx ON assistant_connector_switches (tenant_id);
ALTER TABLE assistant_connector_switches ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_connector_switches FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_connector_switches_tenant_isolation ON assistant_connector_switches
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_connector_switches_migration_bypass ON assistant_connector_switches
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
