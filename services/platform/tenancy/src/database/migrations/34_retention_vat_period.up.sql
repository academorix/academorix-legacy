-- Owner decision P-7 (docs/policies/tenant-erasure.md): financial records kept after an erasure are
-- purged `retention.financial.years` (five at least) after the END of the VAT period each record
-- belongs to, not from when erasure began. The academy's VAT period (`tax.vat.period`: quarterly,
-- the UAE default, or monthly) is erased with its settings, so it is snapshotted onto the tenant
-- row beside the retention years when `due` is published. NULL (an academy already erasing)
-- reads as quarterly.
ALTER TABLE tenants
  ADD COLUMN retention_vat_period text;  -- tax.vat.period at erasure start
