-- Settings audit 2026-10-18, slice 2: a desk receipt keeps the number it was issued with. New
-- receipts take `invoicing.numbering.receiptPrefix` (default RCT); receipts issued before this
-- migration keep the R-000001 form they were printed with, so a prefix change never renumbers one.
ALTER TABLE till_movements ADD COLUMN IF NOT EXISTS receipt_number text NULL;
SELECT set_config('app.bypass_rls', 'on', false);
UPDATE till_movements SET receipt_number = 'R-' || lpad(receipt_seq::text, 6, '0')
  WHERE receipt_seq IS NOT NULL AND receipt_number IS NULL;
SELECT set_config('app.bypass_rls', '', false);
