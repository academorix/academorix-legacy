-- Spec 058 E.34: an optional consolidated family invoice. With `invoicing.family.consolidate` on,
-- a payer's children renewing on the same day in the same branch share one invoice (one line per
-- child). The invoice's own membership_id stays NULL; this table links each line to the
-- membership it bills, so payment reinstates, dunning suspends and dues reach every child.
-- Ids only: no names. RLS ENABLE + FORCE with the tenant policy and the migration bypass.

CREATE TABLE invoice_memberships (
  tenant_id     uuid NOT NULL,
  invoice_id    uuid NOT NULL,
  membership_id uuid NOT NULL,
  athlete_id    uuid NOT NULL,
  line_index    integer NOT NULL CHECK (line_index >= 0),
  PRIMARY KEY (tenant_id, invoice_id, membership_id)
);
CREATE INDEX invoice_memberships_membership_idx ON invoice_memberships (tenant_id, membership_id);
CREATE INDEX IF NOT EXISTS invoice_memberships_tenant_idx ON invoice_memberships (tenant_id);
ALTER TABLE invoice_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY invoice_memberships_tenant_isolation ON invoice_memberships
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY invoice_memberships_migration_bypass ON invoice_memberships
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
