-- Spec 059 requirement 6.6 (spec 055 CD-19): a taken-down output whose community post is under an
-- open report, a child-safety hold or an escalation to the safeguarding lead is kept, hidden, with
-- its objects, until the review closes; closing starts the 30-day window again.
--
--   outputs.review_held_at     set while the hold stands (retention never deletes the row then)
--   outputs.review_closed_at   when the last hold was released; the row's window runs from here
--   handoffs.kind              files_hold / files_release: files keeps (or lets go of) the hidden
--                              objects of the output and every copy made from it, retried until
--                              it lands like the other hand-offs
--
-- Tables created by migration 1 of this feature, not yet in production: the constraint swap
-- validates no live rows.

ALTER TABLE outputs ADD COLUMN review_held_at timestamptz NULL;
ALTER TABLE outputs ADD COLUMN review_closed_at timestamptz NULL;
ALTER TABLE outputs ADD CONSTRAINT outputs_review_hold_chk
  CHECK (review_held_at IS NULL OR state = 'taken_down');

ALTER TABLE handoffs DROP CONSTRAINT handoffs_kind_chk;
ALTER TABLE handoffs ADD CONSTRAINT handoffs_kind_chk
  CHECK (kind IN ('community_remove','files_hide','files_hold','files_release'));
