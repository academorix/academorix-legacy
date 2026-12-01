-- workforce: a handover records that its author sent it to the venue's next shift (ACA-1507).
--
-- `to_staff_id IS NULL` alone cannot say so: a member's account erasure clears the recipient link
-- (`member-erasure.ts`), and a handover written to one named person must never then reach the
-- venue's next shift. `to_next_shift` is true only when the author sent it with no recipient; the
-- people who take over (`rules-handover.ts` `takenOver`) are worked out for those rows alone, and
-- the erasure never sets it. Fail closed: false by default, so no existing row widens (the flag
-- `workforce.handover` is off everywhere, so none exists).
ALTER TABLE workforce_handovers ADD COLUMN to_next_shift boolean NOT NULL DEFAULT false;
ALTER TABLE workforce_handovers ADD CONSTRAINT workforce_handover_next_shift_chk
  CHECK (NOT to_next_shift OR to_staff_id IS NULL);
