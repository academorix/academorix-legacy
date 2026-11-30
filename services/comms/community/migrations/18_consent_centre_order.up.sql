-- community: the Consent Centre answers kept on an athlete's facts are ordered as safety orders
-- them (ACA-2584 D-A), like people's mirror: by the latest decision on record (`decisionsThrough`,
-- now what cc_*_at holds) and then by when safety read the answer (`resolvedAt`, these columns),
-- never by the standing decision's own time, which can be older than a decision it outranks.
-- Times only, no personal data. A row from before keeps its time and no read time (ordered by it).
--
-- RLS: athlete_facts keeps ENABLE + FORCE and its tenant policy; three columns.
ALTER TABLE athlete_facts ADD COLUMN cc_photo_resolved_at timestamptz NULL;
ALTER TABLE athlete_facts ADD COLUMN cc_video_resolved_at timestamptz NULL;
ALTER TABLE athlete_facts ADD COLUMN cc_marketing_resolved_at timestamptz NULL;
