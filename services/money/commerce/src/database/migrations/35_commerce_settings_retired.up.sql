-- Spec 049 task 9: commerce's settings live in the Settings Service (refund threshold, sibling
-- rule, freeze, dunning, instalments, make-up expiry, numbering, due days, currency, reporting
-- currency, plan recommendations). Nothing reads or writes this table any more; `moved_at` marks an
-- academy whose row was copied (settings-move.ts). The table is dropped by a later migration once
-- every row is marked.
ALTER TABLE commerce_settings ADD COLUMN IF NOT EXISTS moved_at timestamptz;
COMMENT ON TABLE commerce_settings IS
  'RETIRED (spec 049 task 9): values live in the Settings Service; kept as the move source only.';
