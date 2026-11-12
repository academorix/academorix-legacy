-- VAT status on the legal entity (owner decision 2026-11-12; money audit D-B1): only `registered`
-- charges VAT, and only on invoices issued on or after `vat_effective_from` (NULL = always, for
-- entities that already carried a number). `unconfirmed` (the default) and `not_registered` charge
-- none. Existing entities with a tax number keep charging: they become `registered` with no
-- effective date; the rest are `unconfirmed` until the owner answers. RLS unchanged (columns only).
ALTER TABLE business_entities ADD COLUMN vat_status text NOT NULL DEFAULT 'unconfirmed'
  CONSTRAINT business_entities_vat_status_check CHECK (vat_status IN ('unconfirmed', 'not_registered', 'registered'));
ALTER TABLE business_entities ADD COLUMN vat_effective_from date NULL;
UPDATE business_entities SET vat_status = 'registered'
 WHERE vat_number IS NOT NULL AND btrim(vat_number) <> '';
