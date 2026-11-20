-- Trial-day assessment from video (AI scope wave 2, flag video.trialDay; lane number 30,
-- renumbered at the AI phase 4 merge). The trial registration records whether the trialist's footage may be used: the
-- guardian's consent for a child, the trialist's own from 18. Additive only.
--
-- video_consent (PII, a decision): { granted, givenBy: guardian | trialist, recordedByUserId,
-- recordedAt, textVersion }. NULL = never asked, which counts as no: the trialist is blurred and
-- gets no clips or stats (video-analysis re-checks it on every read and purge).

ALTER TABLE trial_candidates ADD COLUMN IF NOT EXISTS video_consent jsonb NULL;
