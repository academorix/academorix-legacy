-- wallet (FA-9a, ACA-1283): the passes a member holds for themself — the staff ID shown at the gate
-- and the shop loyalty card shown at the till. Their subject is the holder, so subject_id is NULL
-- (the membership pass keeps naming the athlete). Still no name, date of birth or token stored.

ALTER TABLE wallet_passes ALTER COLUMN subject_id DROP NOT NULL;
ALTER TABLE wallet_passes DROP CONSTRAINT wallet_passes_kind_chk;
ALTER TABLE wallet_passes ADD CONSTRAINT wallet_passes_kind_chk
  CHECK (kind IN ('membership','staff_id','loyalty'));
-- A membership pass always names its athlete; a holder's own pass never names anyone else.
ALTER TABLE wallet_passes ADD CONSTRAINT wallet_passes_subject_chk
  CHECK ((kind = 'membership') = (subject_id IS NOT NULL));
-- One live own pass per kind and holder (NULL subjects are distinct in the membership index).
CREATE UNIQUE INDEX IF NOT EXISTS wallet_passes_one_active_own_idx
  ON wallet_passes (tenant_id, kind, holder_user_id) WHERE status = 'active' AND subject_id IS NULL;
