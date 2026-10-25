-- Spec 058 §6 (ACA-517): deferred revenue for session lots. A `deferred_revenue` ledger entry
-- names the lot it belongs to, so a lot's liability is a SUM over its entries (no stored balance)
-- and the unit roll-forward's money columns come from the ledger. NULL on every other account.
--
-- RLS: ledger_entries keeps ENABLE + FORCE, its tenant policies and its append-only / balanced
-- triggers; a nullable column and a partial index only.
ALTER TABLE ledger_entries ADD COLUMN lot_id uuid NULL; -- entitlement_grants.id (egr_…)
CREATE INDEX ledger_entries_lot_idx ON ledger_entries (tenant_id, lot_id) WHERE lot_id IS NOT NULL;
