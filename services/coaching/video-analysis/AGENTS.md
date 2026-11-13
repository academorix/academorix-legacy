# video-analysis — agent notes

Phase 5a of the video plan (ADR 0041, plan ai-full-scope §9 and §18). Read the ADR, ADR 0042 and
`docs/policies/dpia-video-analysis.md` (DRAFT) before changing anything here.

- **Behind flags, off everywhere.** `video.analysis` (tenant): off → every endpoint is `not_found`
  and no workflow starts. `video.analysis.runner` (global text): only `"fake"` runs; `runnerFor`
  refuses `"batch"` (the stub) and anything else before a job is created. Keep both off / fake until
  the owner signs the video DPIA and the detector licence (ADR 0042).
- **No real provider.** `runner.ts`: `LocalFakeRunner` (the shared fixture result) is the only runner
  that runs; `BatchRunner` throws "not configured until the video DPIA is signed". Storage is the
  files service's local fake (`platform/files/video-storage.ts`). A real runner or bucket reads its
  credentials through `readAppSecret` only.
- **No faces, no frames.** Identity is a shirt number read by OCR plus a coach's confirmation. No
  face recognition, crops, embeddings or images anywhere; the result schema (`VideoResultV1`) is
  strict, so a result with any extra field is refused (`invalid_result`). No video or frame in the
  database (migrations.test.ts checks the columns).
- **Consent decides who exists.** Only an athlete with `safety.videoConsents` (guardian's
  `video_analysis` + `video` yes; an adult's own `video_analysis` yes) can be suggested, assigned or
  shown — re-checked at assignment, approval and every family read. Everyone else stays an
  unidentified track with no numbers. `safety.consent-changed` (a withdrawal) unlinks the tracks,
  deletes their metrics and has development forget the video readings.
- **People review before families see anything.** Numbers reach development
  (`development.recordVideoMeasurements`) only on `approveMatch`, only for coach-confirmed,
  consented athletes, only at or above `VIDEO_FAMILY_CONFIDENCE` (0.7). Families read through
  `videoSummary` (their own child; an adult athlete themself; under-18 athletes see nothing directly).
- **Opponents stay anonymous; review ends exclusion.** Ingest keeps a shirt number, metrics and
  event links only for our side's tracks (`isOurs`); opponents, referees and unsided tracks keep
  none (DPIA section 6). On `approveMatch`, every track of ours not linked to a consented athlete
  becomes "excluded" (`excludeUnlinked`): no number, no suggestion, no metrics.
- **Retention.** Raw video: 30 days after upload (`video-raw-retention` cron → `files.purgeMatchVideo`);
  an upload started but never completed goes once its parts are 30 days old (`pendingBefore`), and
  a replaced pending upload loses its parts at once. Derived numbers: the academy's retention.
  Deleting a match removes its video and rows; approved readings stay in development. Closing the
  academy (tenant erasure `due`) deletes every row here and its `known_tenants` row (`erasure.ts`).
- **Budget before GPU.** `startWorkflow` and `scoreAttempt` ask `ai.admitExternal` first (the
  `ai.engine` kill switch, the academy's AI switch, the month's credits incl. GPU credits against
  the cap, plan allowance and top-ups); refused, no job starts. A player starts at most
  `MAX_ATTEMPTS_PER_DAY` skills attempts in 24 hours.
- **Credits.** Each job's GPU seconds are metered once (`ai.meterExternal`, capability
  `video.analysis`, ref = the job id) and shown as credits per match minute.
- Tenant and scope come from the session; the coach check is competition's answer
  (`competition.fixture` as the caller → `canEnterResult`). Never recompute it here.

## Skills challenges (AI scope wave 2, `skills-*.ts`)

- **Behind its own flag**, `video.skillsChallenges` (tenant, off everywhere): off → every skills
  endpoint is `not_found` and nothing is scored. The runner is the same global
  `video.analysis.runner`: only `"fake"` runs (`skills-runner.ts`; `BatchSkillRunner` refuses
  until the video DPIA section 12 is signed).
- **Who.** The team, the coach check (`development.tests.record` on the team) and the caller's own
  athletes (children; themself when 18 or over) come from `development.skillsTeam` as the caller.
  A coach sets / closes challenges (kinds from `skillChallengesFor(sport)`) and checks uncertain
  attempts; a guardian or adult athlete records. Never recompute any of it here.
- **Consent.** Skills have their own consent kind, `skills_challenges` (`safety.skillsConsents`;
  a child also needs `video`): the field-camera `video_analysis` text does not cover a phone clip
  filmed at home, its sound or a rank. Checked at start, before scoring, before a coach accepts,
  and on every leaderboard / attempts / counts read (`boardAllowed`), so a withdrawal shows at
  once even before the subscriber runs. A first name on a family's leaderboard needs the
  academy's `skills.leaderboard.showNames` AND `safety.leaderboardConsents`; the rule is
  `skillBoardFor` in @academorix/domain, applied only in `leaderboardFor` (`skills-pipeline.ts`).
  A withdrawal deletes the athlete's attempts, clips and skills readings (`onSkillsConsentChanged`).
- **Numbers only.** `SkillResultV1` is strict (no frames, keypoints, faces or ids); a result for
  another counter or unit fails the attempt (`invalid_result`). Results at or above 0.7 confidence
  with no doubt flag count at once and go to development (`skills.<kind>` readings); others wait
  for the coach.
- **Retention.** Raw clip: `skills.clips.retentionDays` (1–30, default 30) after scoring, by the
  `skills-clip-retention` cron (`files.purgeSkillClip`); results stay. Settings in
  `settings-definitions.ts`, read through `skills-settings.ts`.
- **Allowance.** `skills-allowance.ts` is the Video Analytics allowance hook (one short video per
  attempt): a no-op until the allowances pool exists. GPU seconds are metered through
  `ai.meterExternal` (ref = the attempt) meanwhile.

## PII

| Data | Table | Class | Who | Notes |
| --- | --- | --- | --- | --- |
| Match video reference (file id + private object key, never a URL) | `video_matches` | internal | the team's coaches | the raw video itself is a `match_video` file slot (platform/files), never downloadable, purged after 30 days |
| Tracked identities (track id, team side, shirt number, average position, the linked athlete id) | `video_track_identities` | pii | the team's coaches; the athlete's guardians / the adult athlete see only their own child's numbers | only video-consented athletes are linked or suggested; a withdrawal unlinks; no face data |
| Events (kind, time, track, pitch position, confidence) | `video_events` | internal | the team's coaches | track ids only, no athlete id |
| Per-player metrics (metric, value, confidence, athlete id while linked) | `video_player_metrics` | pii | coaches; families after approval, own child, confident numbers only | deleted for an athlete whose consent is withdrawn; never sent to a model unless `ai.video.summaries` and the child's AI consent allow it |
| Job record (stage, runner, attempts, GPU seconds, credits, error code) | `video_jobs` | internal | the team's coaches | no frames, no logs with content |
| Known tenants | `known_tenants` | internal | the retention cron | global by design: tenant uuid only; deleted on tenant erasure |
| Skills challenges (team, kind, coach's note ≤ 200 chars) | `skill_challenges` | internal | the team's coaches; families of the team's athletes | no child data |
| Skills attempts (athlete id, recorder, clip file id + object key, count / time, confidence, doubt flags, coach check) | `skill_attempts` | pii | coaches: all; families: their own child; other families: rank + score, a first name only with show names + `leaderboard_name` | clip purged after the academy's retention (≤ 30 days after scoring); a consent withdrawal deletes the rows; never a frame, keypoint or face |
