-- A credit note for the unpaid balance of a part-paid invoice (money audit D-L5): no refund, no
-- money moves. refund_id becomes nullable; `for_open_amount` marks that kind. RLS unchanged.
ALTER TABLE credit_notes ALTER COLUMN refund_id DROP NOT NULL;
ALTER TABLE credit_notes ADD COLUMN for_open_amount boolean NOT NULL DEFAULT false;
