-- community: the people snapshot seq last applied per athlete (athlete-updated `sourceSeq`, people's
-- `athletes.facts_seq`, a commit-ordered counter). Pub/Sub has no order and the wall clock is no
-- judge of it: an older snapshot arriving late (esp. photo consent granted after a withdrawal)
-- must not undo a newer one. NULL = no versioned snapshot applied yet.
--
-- RLS: athlete_facts keeps ENABLE + FORCE and its tenant policy; one column.
ALTER TABLE athlete_facts ADD COLUMN source_seq bigint NULL;
