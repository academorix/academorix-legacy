-- Freeze who issued an invoice and to whom (money audit D-B2): the supplier's legal name, address,
-- tax and registration numbers, branch, the regime, and the payer's name — as at issue. The PDF and
-- the emails render from this snapshot, so editing the legal entity or moving a branch to another
-- entity never changes a document already sent. Invoices issued before this migration have NULL; the
-- service fills it ONCE from the entity as it is now the first time such an invoice is rendered (the
-- entity lives in another service's database, so SQL cannot backfill it). RLS is unchanged.
ALTER TABLE invoices ADD COLUMN snapshot jsonb NULL;

-- An issued invoice's number, currency, lines, amounts, rate, entity and issue date never change,
-- and neither does its snapshot once set (it may be set once from NULL, or cleared with the payer
-- when that person is erased). Status, paid / void dates, reminders and notes stay editable.
CREATE OR REPLACE FUNCTION invoices_guard_issued() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.number IS DISTINCT FROM OLD.number
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.lines IS DISTINCT FROM OLD.lines
     OR NEW.subtotal_minor IS DISTINCT FROM OLD.subtotal_minor
     OR NEW.discount_minor IS DISTINCT FROM OLD.discount_minor
     OR NEW.tax_minor IS DISTINCT FROM OLD.tax_minor
     OR NEW.total_minor IS DISTINCT FROM OLD.total_minor
     OR NEW.rate_bps IS DISTINCT FROM OLD.rate_bps
     OR NEW.entity_id IS DISTINCT FROM OLD.entity_id
     OR NEW.issued_on IS DISTINCT FROM OLD.issued_on THEN
    RAISE EXCEPTION 'an issued invoice''s number, lines, amounts, rate, entity and issue date cannot be changed (invoice %)', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.snapshot IS NOT NULL AND NEW.snapshot IS DISTINCT FROM OLD.snapshot
     AND NEW.payer_user_id IS NOT DISTINCT FROM OLD.payer_user_id THEN
    RAISE EXCEPTION 'an issued invoice''s supplier and payer snapshot cannot be changed (invoice %)', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invoices_guard_issued BEFORE UPDATE ON invoices
  FOR EACH ROW EXECUTE FUNCTION invoices_guard_issued();
