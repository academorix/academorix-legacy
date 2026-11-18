# Where `services/coaching/video-analysis` reads or writes an athlete id (17 Nov 2026)

Input for the connector move after the restructure window. **No code was changed** to make this list. Lines are at commit `d53f6e2e9`
on `feat/video-day1-2026-11-17`, non-test files only (grep for `athleteId`, `athleteIds`, `suggestedAthleteId`, `athlete_id`).
Rule from the PII table: the worker and the result schema never see an athlete id; identity is a shirt number plus a coach's confirmation.
The ids below are all inside the service, its database and its calls to other services.

## 1. Stored (database columns, one id per row)

| Where | What |
|---|---|
| `entities.ts:96-97` | `video_track_identities.athleteId` (coach-confirmed, nullable) and `suggestedAthleteId` (shirt-number suggestion, nullable) |
| `entities.ts:134` | `video_player_metrics.athleteId` (set only while the track is linked and consented) |
| `entities.ts:78` | `RosterSnapshot` type, `{ athleteId, jersey }[]`, kept on a batch job (`rosterSnapshot`, cleared when the job settles) |
| `highlight-entities.ts:21` | `video_highlight_reels.athleteId` (the featured player) |
| `highlight-entities.ts:71` | `video_highlight_people.athleteId` (each person left visible in a reel) |
| `skills-entities.ts:44` | `skill_attempts.athleteId` (the recorder) |

## 2. Written (a value goes into a row)

| Where | What |
|---|---|
| `pipeline.ts:525-526, 577` | ingest of a result: new track rows get `athleteId: null` and a `suggestedAthleteId` looked up by shirt number among consented roster athletes (`byNumber`, built at `pipeline.ts:495-499`); new metric rows get `athleteId: null` |
| `pipeline.ts:631-640` | `linkTrack`: sets or clears `athleteId`, `confirmedBy`, `confirmedAt`, and copies the id onto the metric rows of the track |
| `pipeline.ts:668` | `excludeUnlinked` (on approval): clears `suggestedAthleteId` of unlinked tracks |
| `pipeline.ts:681-704` | `unlinkAthlete` (consent withdrawal): clears `athleteId` and `suggestedAthleteId` everywhere for one athlete |
| `api.ts:316-325` | `setTrackIdentity` (coach confirms): checks the id is on the roster and consented, then `linkTrack` |
| `api.ts:392` | approval: builds the per-athlete metric payload sent to development (`recordVideoMeasurements`) |
| `highlights.ts:212-229, 269-270` | cutting a reel: one reel row per featured athlete, one people row per featured and visible athlete |
| `skills-api.ts:334, 345` | starting an attempt: the recorder's id on the attempt row |
| `internal.ts:74, skills-internal.ts:123, highlights.ts:779-801` | deletes or unlinks by athlete id on consent withdrawal (below) |

## 3. Read (a stored or received id is compared or looked up)

| Where | What |
|---|---|
| `access.ts:68, 99-115` | the coached fixture's roster (`{ athleteId, name, jersey }[]`) and the consent / care-context reads for those ids (`consentedAthletes`, family relation `selfAthleteId`, `childIds`) |
| `pipeline.ts:139-140, 153, 184-198` | the review view: counts of identified and to-confirm tracks, names by roster id, `athleteName`, `suggestedName`, `consented` |
| `pipeline.ts:419, 495-499` | roster handed to the batch job record and to the shirt-number matching (ids never go to the worker) |
| `pipeline.ts:654` | which tracks are linked |
| `api.ts:268, 288-301, 362-375, 488-516` | roster ids for the identity view, the athlete's own roster check, the approval read of linked tracks, and the family summary (`videoSummary`, own children only) |
| `moment.ts:69-75, 147` | Coach Studio moment: names only for confirmed, consented tracks; the saved board gets `athleteId: null` |
| `ask.ts:73-107` | "Ask about this match": a first name only for a confirmed, consented track; the fact carries the id only when named |
| `highlights.ts:109, 181-204, 434-470, 509-519, 609-624, 669-694, 761-762` | reels: linked tracks, consent re-checks, roster first names, the family query, the wire fields |
| `skills-access.ts:52-71`, `skills-api.ts:94-109, 288-345, 439, 482`, `skills-pipeline.ts:85-171, 293, 307` | skills: own children, roster, consent for the recorder, leaderboard rows |

## 4. Received in an event (carries an athlete id)

| Where | What |
|---|---|
| `internal.ts:70-82` | `safety.consent-changed`: unlink tracks, delete metrics via `development.forgetVideoMeasurements`, audit line with the athlete id as `target.athleteId` |
| `highlights-internal.ts:35` | same event, `withdrawForAthlete`: delete every reel the athlete features or appears in |
| `skills-internal.ts:118-137` | same event for skills: delete attempts, `development.forgetSkillResults`, audit |

## 5. Sent to other services (calls that carry athlete ids)

| Call | Where | Purpose |
|---|---|---|
| `safety.videoConsents({ athleteIds })` | `access.ts:99` | who may be suggested, linked or shown |
| `safety.careContext({ athleteIds })` | `access.ts:112`, `highlights.ts:611` | guardians and age (family reads; reel notice recipients) |
| `safety.skillsConsents`, `safety.leaderboardConsents` | `skills-access.ts:52, 71` | skills consents |
| `development.recordVideoMeasurements` | `api.ts:406` (approval, payload built at `api.ts:371-392`) | approved readings for linked athletes |
| `development.forgetVideoMeasurements`, `forgetSkillResults` | `internal.ts:75`, `skills-internal.ts:125` | forget on consent withdrawal |
| `competition.fixture` / `competition` | `access.ts` (the fixture's roster comes back with ids) | roster, coach check |
| `notifications.emitIntents` | `highlights.ts:624` (`athleteId` on the family intent) | the reel-ready notice; no child name in the text. The coach analysis notice carries no athlete id |
| audit | `internal.ts:80`, `highlights.ts:544, 585, 799`, `skills-internal.ts:132-134` | ids only (`target.athleteId`) |

## 6. Sent to clients (wire types)

`wire.ts:69, 72` (track identity: confirmed and suggested id), `wire.ts:87, 138, 164, 209` (roster, summary, metrics, athlete rows),
`highlight-wire.ts:28, 81, 83` (reel's athlete, featured and visible ids), `skills-wire.ts:8, 48, 72, 88` (attempt, leaderboard, recorders).
All read paths above are what fill these; opponents, referees and unsided tracks never carry one.

## 7. Tests (counts only; they follow the code)

`video.test.ts` 23, `skills.test.ts` 29, `highlights.test.ts` 16, `moment.test.ts` 14, `stats.test.ts` 6, `skills-isolation.test.ts` 3,
`rfdetr-e2e.test.ts` 5, `erasure.test.ts` 2, `isolation.test.ts` 1, `test-world.ts` 8.

## 8. For the connector move

- Everything an athlete id does here is either (a) a column on a row of this service, (b) a consent or roster read from `safety` / `competition`,
  or (c) a write to `development`. A connector that moves video analysis would keep (a) and replace (b) and (c) with two ports: "consents and
  roster for these ids" and "record or forget readings for this id".
- The only inbound event with an athlete id is `safety.consent-changed`; all three handlers (`internal.ts`, `highlights-internal.ts`,
  `skills-internal.ts`) must move together.
- Nothing in `workers/video-analysis` sees an id (`workerSpecOf`, `batch-plan.ts`): the spec carries shirt numbers and our side only.
