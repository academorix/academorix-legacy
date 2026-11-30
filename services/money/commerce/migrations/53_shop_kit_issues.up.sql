-- Kit handed out from stock at registration (ACA-1912, ID-5): two more reasons on the ONE stock
-- ledger. `issued` takes kit off a node's shelf for a registration (and the member it names);
-- `issue_reversed` puts one issued line back when the registration is declined or withdrawn. No
-- separate count: the member's kit is read back from these movements. Append-only as before: a
-- reversal is a new movement pointing at the line it compensates, never an update or a delete.
-- New columns hold ids only (registration, athlete, the reversed movement); no personal data.
-- The table keeps RLS ENABLE + FORCE from migration 51.

-- Widen the reason list (the constraint is found by its definition, whatever Postgres named it).
DO $$
DECLARE
  reason_check text;
BEGIN
  FOR reason_check IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'shop_stock_movements'::regclass AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%transfer_out%'
  LOOP
    EXECUTE format('ALTER TABLE shop_stock_movements DROP CONSTRAINT %I', reason_check);
  END LOOP;
END $$;
ALTER TABLE shop_stock_movements ADD CONSTRAINT shop_stock_movements_reason_check CHECK (reason IN
  ('received', 'adjusted', 'counted', 'transfer_in', 'transfer_out', 'sold', 'returned',
   'issued', 'issue_reversed'));

ALTER TABLE shop_stock_movements ADD COLUMN IF NOT EXISTS registration_id uuid NULL; -- rgn_…
ALTER TABLE shop_stock_movements ADD COLUMN IF NOT EXISTS athlete_id uuid NULL;      -- ath_…, when known
ALTER TABLE shop_stock_movements ADD COLUMN IF NOT EXISTS reverses_id uuid NULL;     -- the issued ssm_…

-- An issue takes stock and names its registration; a reversal puts stock back and names both the
-- registration and the line it reverses; every other movement names neither.
ALTER TABLE shop_stock_movements ADD CONSTRAINT shop_stock_movements_kit_shape CHECK (
  (reason = 'issued' AND registration_id IS NOT NULL AND delta < 0 AND reverses_id IS NULL)
  OR (reason = 'issue_reversed' AND registration_id IS NOT NULL AND delta > 0
      AND reverses_id IS NOT NULL)
  OR (reason NOT IN ('issued', 'issue_reversed') AND registration_id IS NULL
      AND athlete_id IS NULL AND reverses_id IS NULL)
);

-- A line is put back at most once, whoever retries.
CREATE UNIQUE INDEX IF NOT EXISTS shop_stock_movements_reversed_once
  ON shop_stock_movements (tenant_id, reverses_id) WHERE reverses_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS shop_stock_movements_registration_idx
  ON shop_stock_movements (tenant_id, registration_id, created_at)
  WHERE registration_id IS NOT NULL;
