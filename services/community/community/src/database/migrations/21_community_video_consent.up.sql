-- community: ACA-3163 (CTO ruling 2 Dec, FIG-88). Community live, clips and replays rest on the
-- Consent Centre's own `community_video` answer (its own wording version, read in force), no
-- longer on the coaching `video` answer. Its answer is kept on the athlete's facts like photo and
-- marketing: the answer, the latest decision on record (`decisionsThrough`) and when safety read it
-- (`resolvedAt`), the keys it is ordered by (consent-order.ts, ACA-2584 D-A).
--
-- Nothing is copied from cc_video: every row starts with no answer (null = no), so every family is
-- asked fresh and no child appears in community video on a coaching video yes. cc_video stays,
-- no longer written or read. Times and a yes/no only, no personal data.
--
-- RLS: athlete_facts keeps ENABLE + FORCE and its tenant policy; three nullable columns.
ALTER TABLE athlete_facts ADD COLUMN IF NOT EXISTS cc_community_video boolean NULL;
ALTER TABLE athlete_facts ADD COLUMN IF NOT EXISTS cc_community_video_at timestamptz NULL;
ALTER TABLE athlete_facts ADD COLUMN IF NOT EXISTS cc_community_video_resolved_at timestamptz NULL;
