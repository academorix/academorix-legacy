# Video consent for a child: note to counsel (DRAFT)

Status: **DRAFT. Not reviewed by counsel. Nothing here is sent anywhere or switched on.** Prepared on
26 Nov 2026 for ACA-871 (backlog row V26, Audit A Vision) on the CTO's instruction ("apply all
recommendations"). It is the cover page for the guardian text in
`docs/policies/ai-consent-texts.md` section **B12** (English final for review; Arabic and Russian
are drafts waiting for a native read). Read with `docs/policies/dpia-video-analysis.md` (sections 6,
13, 14 and 16).

**What we ask counsel.** (1) Is B12 an adequate basis for a guardian's informed, specific opt-in for
a minor's video analysis and skills challenges? (2) Should any claim below be weakened, because the
code does not hold it in every case? (3) Is "may keep its sound until deleted" acceptable for raw
video, or must audio be removed at upload?

**How the product holds it.** Opt-in only: no answer is no. A yes counts only while it was given to
the current wording (`consentGrantCurrent`, `packages/academorix/domain/src/safety/consent.ts:210`);
a change of wording raises the version and asks again, it never deletes. Live versions:
`VIDEO_ANALYSIS_CONSENT_TEXT_VERSION` and `SKILLS_CHALLENGES_CONSENT_TEXT_VERSION` = `2026-11-23.1`.

| # | Claim in B12 | Enforced by | Tested in |
| --- | --- | --- | --- |
| 1 | Sound is removed before any video is measured | The worker decodes frames with `-an` (no audio stream): `workers/video-analysis/worker/stages/frames.py:108` (match video), `worker/skills/sources.py:52` (skills clips) | `workers/video-analysis/tests/test_skills_counters.py:196` |
| 2 | Clips for coaches and families have no sound | Clip cutting drops audio: `workers/video-analysis/worker/clips.py:342` | `workers/video-analysis/tests/test_clips.py` |
| 3 | Raw video keeps its sound until deleted; it can't be downloaded | Uploads are stored as sent; no download route in `services/coaching/video-analysis`; skills raw clip "never downloadable" (`skills-wire.ts:53`); reels are signed 5-minute links through the owner route only (`highlights.ts:60`) | `video.test.ts`, `skills.test.ts` |
| 4 | No face recognition; no face stored; no voice used | Identity from kit colour and shirt-number OCR only (`worker/stages/identity.py:1`, `worker/detectors/base.py:8`); every result schema is `.strict()` and refuses a face, crop or embedding field (`packages/academorix/domain/src/video/result-schema.ts:13`, `worker/schema.py:5`, `worker/skills/schema.py:5`) | `stats.test.ts`, `workers/video-analysis/tests/test_schema_fixture.py` |
| 5 | A coach confirms who is who; families see numbers only after approval and only when confident | Numbers reach families only once the coach approves (`services/coaching/video-analysis/api.ts:346`), filtered by `videoConfident` at 0.7 (`result-schema.ts:271`, `api.ts:388`, `:513`) | `video.test.ts` |
| 6 | Other families never see your child's numbers or clips; without a yes your child is blurred | Reel visibility is fail-closed: only coach-confirmed tracks with a current consent stay visible (`packages/academorix/domain/src/video/highlights.ts:143`); a result that left anyone else visible is refused (`highlights.ts:16`); blur settings `services/coaching/video-analysis/highlights.ts:283` | `highlights.test.ts` |
| 7 | With a yes, your child may appear unblurred in a teammate's reel | Same rule (#6): consented, confirmed teammates are on the keep list | `highlights.test.ts` |
| 8 | Anonymous ranks; a first name only with the academy setting AND `leaderboard_name` | `skillBoardFor` (`packages/academorix/domain/src/video/skills.ts:293`), applied server-side (`skills-pipeline.ts:160`); `skills.leaderboard.showNames` default off (`settings-definitions.ts:19`) | `skills.test.ts:116` |
| 9 | Measured only with a yes (child: also `video`) | `videoAnalysisGranted` (`consent.ts:106`), `skillsChallengesGranted` (`consent.ts:172`), read per job via `safety.videoConsents` (`services/care/safety/internal.ts:706`) | `video-consent.test.ts`, `skills-isolation.test.ts` |
| 10 | Raw video deleted 30 days after upload | `RAW_RETENTION_MS` (`pipeline.ts:68`), daily cron `runRetention` (`internal.ts:109`, `:173`), abandoned uploads too | `video.test.ts` |
| 11 | Skills clips deleted within 30 days (academy may choose sooner) | `clipRetentionDays` 1 to 30 (`skills-settings.ts:48`, `settings-definitions.ts:35`), cron `runSkillsRetention` (`skills-internal.ts:63`) | `skills.test.ts` |
| 12 | Highlight clips kept to season end, or a year if no end date | `highlightRetentionUntil` (`domain/src/video/highlights.ts:317`), cron in `highlights-internal.ts:49` | `highlights.test.ts` |
| 13 | Withdrawal deletes clips, reels and numbers at once; no later measurement | `safety.consent-changed` subscribers: `onConsentChanged` unlinks tracks, deletes metrics, development forgets readings (`internal.ts:71`); `onHighlightConsentChanged` deletes reels and files (`highlights-internal.ts:30`); `onSkillsConsentChanged` deletes attempts, clips, readings (`skills-internal.ts:114`) | `video.test.ts`, `highlights.test.ts`, `skills.test.ts` |
| 14 | Hosted in Doha, Qatar; nothing kept in Ireland | Infrastructure, not app code: DPA v1.0 section 8, ADR 0045 (worker keeps nothing, presigned URLs only) | none in code |

**What the code does not hold (say so, or change the text).**

- "At once" on withdrawal means as soon as the event is delivered (Pub/Sub, normally seconds),
  retried until it succeeds; raw video already recorded stays until its 30 days, as B12 says.
- "Nobody listens to it" is a rule for people (no playback route has audio for clips); the raw file
  still holds sound until purged (#3). Question (3) asks if that is enough.
- "Numbers kept as long as the academy keeps performance records" depends on the academy's own
  retention settings in development, not on this service.
- Claim 14 is an infrastructure and contract fact; counsel should read it against the DPA and the
  processor list, not this table.

**After approval** (not done by this pack): the text goes into the catalog in en, ar and ru, both
text versions are raised, and every earlier yes is asked again on the next open.
