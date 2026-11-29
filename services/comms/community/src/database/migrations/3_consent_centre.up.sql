-- PR 874 review, finding 1: one source of truth for media consent. The Consent Centre
-- (safety.consent-changed, backfilled from safety.mediaConsents) keeps its latest explicit photo
-- and video answers here next to people's `photo_consent`. The strictest wins: an explicit "no"
-- in either place means no. Video (clips, live, replays) also needs the video answer not to be "no".
ALTER TABLE athlete_facts ADD COLUMN cc_photo boolean NULL;        -- Consent Centre photo answer (null = no decision)
ALTER TABLE athlete_facts ADD COLUMN cc_photo_at timestamptz NULL;
ALTER TABLE athlete_facts ADD COLUMN cc_video boolean NULL;        -- Consent Centre video answer (null = no decision)
ALTER TABLE athlete_facts ADD COLUMN cc_video_at timestamptz NULL;
