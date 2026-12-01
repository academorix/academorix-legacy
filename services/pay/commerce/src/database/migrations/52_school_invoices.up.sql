-- School invoices and split charges (ACA-783, P33 / R1-67 "Schools that pay", slice 2).
--
-- A school invoice is an ordinary invoice (numbering, VAT, ledger, ZATCA, pay link, payments,
-- void) billed to the academy's walk-in payer, exactly like a guest invoice (V21): a school is not
-- an identity user, dunning and late fees skip that payer, and the snapshot names the school as
-- the buyer (legal name, tax number, address). This table says which account an invoice bills and
-- which purchase order it draws down. A purchase order's drawn amount is DERIVED from the totals of
-- its invoices that are not void, never stored; issuing past its limit is refused (the hard cap).
--
-- `school_invoice_shares` records how a split charge was divided: per athlete, the account's rule
-- as applied, the charge (before VAT), the school's share and the family invoice that took the
-- rest. Ids, rules and integer minor units only: no name, no contact.
--
-- Both tables: tenant-wide (no scope column, like `billing_accounts`), RLS ENABLE + FORCE, tenant
-- isolation + migration bypass, hard-deleted with the academy (the invoices themselves are
-- anonymised by the erasure, their snapshot with the school's name cleared).

-- The school's postal address for the tax document (a ZATCA standard invoice needs the buyer's
-- address). A business address, all parts or none: { street, buildingNumber, district, city,
-- postalCode, country, additionalNumber? }.
ALTER TABLE billing_accounts ADD COLUMN address jsonb NULL;

CREATE TABLE school_invoices (
  invoice_id        uuid PRIMARY KEY,               -- inv_…
  tenant_id         uuid NOT NULL,
  account_id        uuid NOT NULL REFERENCES billing_accounts (id) ON DELETE CASCADE,
  purchase_order_id uuid NULL REFERENCES purchase_orders (id) ON DELETE CASCADE,
  kind              text NOT NULL CHECK (kind IN ('direct', 'split')),
  created_at        timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS school_invoices_tenant_idx ON school_invoices (tenant_id);
CREATE INDEX IF NOT EXISTS school_invoices_account_idx ON school_invoices (tenant_id, account_id);
CREATE INDEX IF NOT EXISTS school_invoices_po_idx
  ON school_invoices (purchase_order_id) WHERE purchase_order_id IS NOT NULL;
ALTER TABLE school_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY school_invoices_tenant_isolation ON school_invoices
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY school_invoices_migration_bypass ON school_invoices
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE school_invoice_shares (
  tenant_id         uuid NOT NULL,
  school_invoice_id uuid NOT NULL REFERENCES school_invoices (invoice_id) ON DELETE CASCADE,
  athlete_id        uuid NOT NULL,
  split_kind        text NOT NULL CHECK (split_kind IN ('percent', 'fixed_minor')),
  split_value       integer NOT NULL CHECK (split_value > 0),
  charge_minor      bigint NOT NULL CHECK (charge_minor > 0),
  share_minor       bigint NOT NULL CHECK (share_minor > 0 AND share_minor <= charge_minor),
  family_invoice_id uuid NULL,                      -- inv_… of the family's part; null: the school paid all
  created_at        timestamptz NOT NULL,
  PRIMARY KEY (school_invoice_id, athlete_id)
);
CREATE INDEX IF NOT EXISTS school_invoice_shares_tenant_idx ON school_invoice_shares (tenant_id);
CREATE INDEX IF NOT EXISTS school_invoice_shares_athlete_idx
  ON school_invoice_shares (tenant_id, athlete_id);
ALTER TABLE school_invoice_shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_invoice_shares FORCE ROW LEVEL SECURITY;
CREATE POLICY school_invoice_shares_tenant_isolation ON school_invoice_shares
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY school_invoice_shares_migration_bypass ON school_invoice_shares
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
