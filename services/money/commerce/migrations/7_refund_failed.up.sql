-- S.77: a card refund Stripe could not return. The refund keeps `failed`; a debit note (its own
-- number, mirroring the credit note's net / tax) reverses the credit note for the tax record, and
-- staff resolve the failure from the approvals inbox (credit the wallet instead, or close it).
CREATE TABLE debit_notes (
  id               uuid PRIMARY KEY,             -- dbn_…
  tenant_id        uuid NOT NULL,
  number           text NOT NULL,
  invoice_id       uuid NOT NULL,
  refund_id        uuid NOT NULL,
  credit_note_id   uuid NOT NULL,                -- the credit note this reverses
  issued_on        date NOT NULL,
  reason           text NOT NULL,
  net_minor        bigint NOT NULL,
  tax_minor        bigint NOT NULL,
  total_minor      bigint NOT NULL,
  currency         text NOT NULL,
  issuer_entity_id uuid NULL,
  qr               text NULL,                    -- ZATCA Phase 1 QR (tags 1–5) for a KSA issuer
  CONSTRAINT debit_notes_number_key UNIQUE (tenant_id, number),
  CONSTRAINT debit_notes_refund_key UNIQUE (tenant_id, refund_id)
);
CREATE INDEX IF NOT EXISTS debit_notes_tenant_idx ON debit_notes (tenant_id);
ALTER TABLE debit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE debit_notes FORCE ROW LEVEL SECURITY;
CREATE POLICY debit_notes_tenant_isolation ON debit_notes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY debit_notes_migration_bypass ON debit_notes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- How a failed refund was resolved: `reissued_to_wallet` (a new wallet refund, reissued_refund_id)
-- or `closed` (staff settled it outside the app). Null while it waits in the approvals inbox.
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS debit_note_id uuid NULL;
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS resolution text NULL;
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS reissued_refund_id uuid NULL;
