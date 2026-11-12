-- Refunds paid out by the academy by hand (audit 1, B3): cash, bank transfer, card terminal.
-- The refund is booked (credit note, ledger: Dr refunds + vat, Cr refunds_payable) but no money
-- moved until staff record who paid it out and when. `payout_status` is NULL for card / wallet
-- refunds; `pending` until the payout is recorded, then `paid`. RLS is unchanged (columns only).
ALTER TABLE refunds ADD COLUMN payout_status text NULL
  CONSTRAINT refunds_payout_status_check CHECK (payout_status IN ('pending', 'paid'));
ALTER TABLE refunds ADD COLUMN paid_out_by uuid NULL;
ALTER TABLE refunds ADD COLUMN paid_out_at timestamptz NULL;
ALTER TABLE refunds ADD COLUMN payout_reference text NULL;
