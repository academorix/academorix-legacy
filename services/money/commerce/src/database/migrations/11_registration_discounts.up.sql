-- Row 12.17: a discount can target `registration` — the first membership invoice issued when a
-- registration is accepted — not only order kinds. Its redemption then has no order: it records
-- the membership instead. Exactly one of the two is set.
--
-- RLS: discount_redemptions keeps ENABLE + FORCE and its tenant policies; columns only.
ALTER TABLE discount_redemptions ALTER COLUMN order_id DROP NOT NULL;
ALTER TABLE discount_redemptions ADD COLUMN membership_id uuid NULL;
ALTER TABLE discount_redemptions ADD CONSTRAINT discount_redemptions_one_source
  CHECK ((order_id IS NULL) <> (membership_id IS NULL));
