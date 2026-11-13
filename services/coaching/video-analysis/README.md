# video-analysis

Recorded match analysis, phase 5a (ADR 0041). The coach of a fixture's team starts an analysis,
uploads the recorded match straight to private storage with signed part URLs, the per-match job
runs through the runner seam, the coach confirms who is who (shirt number, never a face) and
approves; confident numbers of video-consented athletes then become metric readings and coach-
approved PlayerCard suggestions in development, and families see their own child's numbers.

Everything is behind `video.analysis` (off everywhere) and only the local fake runner runs
(`video.analysis.runner` = `"fake"`), until the owner signs the video DPIA and ADR 0042.

## Endpoints

| Endpoint | Who | What |
| --- | --- | --- |
| `POST /video/matches` | coach of the fixture's team | start (one per fixture and team) |
| `GET /video/matches?fixtureId=` | coach | the fixture's match |
| `GET /video/matches/:id` | coach | status, job, credits per match minute |
| `POST /video/matches/:id/upload` | coach | signed multipart upload into the private `match_video` slot |
| `POST /video/matches/:id/uploaded` | coach | completes the upload, starts the workflow (runner must be `"fake"`) |
| `GET /video/matches/:id/identities` | coach | tracks, suggestions, metrics with confidence, roster with consent |
| `PUT /video/matches/:id/identities/:trackId` | coach | link / clear a track (consented roster athletes only) |
| `POST /video/matches/:id/approve` | coach | "Review and share": confident numbers to development |
| `DELETE /video/matches/:id` | coach | delete the analysis and its raw video |
| `GET /video/fixtures/:fixtureId/summary` | guardian (own child), adult athlete (self), coach | approved, confident numbers |
| `POST /internal/video/jobs/:id/result` | internal | a job's `VideoResultV1` (validated against the shared schema) |
| `POST /internal/video/match-stats` | internal | the assistant's `video.match_summary` read (same persona rules) |

Cron `video-raw-retention` (daily) purges raw video 30 days after upload, and the parts of an
upload never completed once they are 30 days old. Subscriber `video-analysis-consent` (on
`safety.consent-changed`) unlinks and deletes on a withdrawal. Subscriber
`video-analysis-tenant-erasure` (on `tenancy.tenant-erasure-requested` `due`) deletes the academy's
rows here and its `known_tenants` row.

## Pipeline

`runner.ts` (`LocalFakeRunner` / `BatchRunner` stub) → `pipeline.ts` (`startWorkflow`,
`ingestResult`: schema check, GPU metering via `ai.meterExternal`, tracks / events / metrics,
identity suggestions among consented roster athletes) → coach review (`api.ts`). The Python worker
skeleton lives in `workers/video-analysis`; its fake pipeline produced the shared fixture result.
The durable workflow library (ADR 0016) replaces the inline run when the batch runner lands.

## Skills challenges (AI scope wave 2)

A coach sets a challenge for a team from the sport's catalogue (`skillChallengesFor(sport)` in
@academorix/domain: keep-ups / juggling, wall passes in 30 s, cone dribble, bounces in 30 s); a
guardian (their child) or an adult athlete (themself) films an attempt of up to 60 s on the phone;
the worker (`workers/video-analysis/worker/skills/`) counts or times it from RTMPose body keypoints
and the ball; confident results count at once and go on progress (`skills.<kind>` readings) and the
team leaderboard, uncertain ones wait for the coach. Behind `video.skillsChallenges` (off
everywhere); only the local fake runner runs. DPIA: `docs/policies/dpia-video-analysis.md` section 12.

| Endpoint | Who | What |
| --- | --- | --- |
| `GET /video/skills/teams` | coach, family | the teams the caller coaches and their children's teams, open challenges |
| `GET /video/skills/teams/:teamId/challenges` | coach, family of the team | challenges; the sport's catalogue for the coach |
| `POST /video/skills/challenges` | the team's coach | set a challenge (a kind the sport offers) |
| `POST /video/skills/challenges/:id/close` | the team's coach | no new attempts; the leaderboard stays |
| `GET /video/skills/challenges/:id` | coach, family | leaderboard (privacy rule applied), attempts the caller may see, who they may record for |
| `POST /video/skills/challenges/:id/attempts` | guardian (own child), adult athlete (self) | start an attempt (open challenge, `skills_challenges` consent) |
| `POST /video/skills/attempts/:id/upload` | the recorder's family | signed multipart upload into the private `skill_clip` slot (≤ 60 s) |
| `POST /video/skills/attempts/:id/uploaded` | the recorder's family | completes the upload and scores it (runner must be `"fake"`) |
| `POST /video/skills/attempts/:id/review` | the team's coach | accept an uncertain attempt or reject one |
| `DELETE /video/skills/attempts/:id` | the athlete's family, the coach | delete the attempt, its clip and its progress reading |
| `POST /internal/video/skills/attempts/:id/result` | internal | an attempt's `SkillResultV1` (the batch worker's callback seam) |

Cron `skills-clip-retention` (daily) purges raw clips after the academy's retention
(`skills.clips.retentionDays`, ≤ 30 days after scoring). Subscriber `video-skills-consent` (on
`safety.consent-changed`) deletes a withdrawn athlete's attempts. Migration `30_skills.up.sql`
(numbered from 30 for the wave 2 merge).
