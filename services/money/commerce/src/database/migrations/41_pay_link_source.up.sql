-- Who minted a pay link (payer in the app / staff / the reminder job), so a payer's own new link
-- revokes only the payer's own earlier one and never a link staff sent. Rows from before are staff
-- or system links; created_by NULL = system. Table stays global (token hash, ids only).
ALTER TABLE invoice_pay_links ADD COLUMN source text NOT NULL DEFAULT 'staff'
  CONSTRAINT invoice_pay_links_source_check CHECK (source IN ('staff', 'payer', 'system'));
UPDATE invoice_pay_links SET source = 'system' WHERE created_by IS NULL;
CREATE INDEX invoice_pay_links_payer_recent ON invoice_pay_links (tenant_id, created_by, created_at)
  WHERE source = 'payer';
