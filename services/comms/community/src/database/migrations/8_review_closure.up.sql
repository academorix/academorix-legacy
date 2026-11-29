-- PR 874 re-review, findings C and D: an escalation stays open until the safeguarding lead (or,
-- for an item that isn't a child-safety matter, a moderator) closes the review. A decision that
-- closes it is marked here, so "is this item still under review?" has one answer.
ALTER TABLE moderation_actions ADD COLUMN closes_review boolean NOT NULL DEFAULT false;
