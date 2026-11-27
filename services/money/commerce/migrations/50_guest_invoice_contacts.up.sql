-- V21 (venue hire, owner YES 19 Nov): an outside hirer with no account pays through a guest pay link. The invoice is
-- billed to the academy's walk-in payer and its snapshot holds the hirer's NAME only (no email by design), so the
-- address for the receipt lives here, one row per guest invoice: ids and the address, nothing else. Deleted with the
-- tenant (erasure) and after the retention setting `commerce.guestContactRetentionDays` (default 90 days).
CREATE TABLE guest_invoice_contacts (
  invoice_id  uuid PRIMARY KEY,                  -- inv_…
  tenant_id   uuid NOT NULL,
  payer_email text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX guest_invoice_contacts_tenant_idx ON guest_invoice_contacts (tenant_id);
ALTER TABLE guest_invoice_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE guest_invoice_contacts FORCE ROW LEVEL SECURITY;
CREATE POLICY guest_invoice_contacts_tenant_isolation ON guest_invoice_contacts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY guest_invoice_contacts_migration_bypass ON guest_invoice_contacts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
