-- Row 2.48 (decision D-2): a refund freezes its conversion into the reporting currency too,
-- like the invoice and each payment already do (17_fx). One row per refund, append-only;
-- subject_key = the refund's ledger posting key (`refund:<rfd_…>`), unique per refund.
ALTER TABLE fx_conversions DROP CONSTRAINT fx_conversions_subject_check;
ALTER TABLE fx_conversions
  ADD CONSTRAINT fx_conversions_subject_check CHECK (subject IN ('invoice', 'payment', 'refund'));
