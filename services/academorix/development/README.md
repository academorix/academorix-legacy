# development

The player card (current values per placement + an append-only assessment history, one card
per season), performance tests (bulk atomic results, coded norms, PB detection), the card
suggestion queue (PBs, gala times, wearable data — coach approval, applied only when an
assessment is saved), pathways (promotion opens a transfer in people), scouting (restricted)
and awards / certificates (the minors consent rule). Rules live in `@academorix/domain`
(`development/*`, `player-card`, `wearables`); this service maps them onto rows.

| Endpoint                | Method | Path                                                                   | Auth     | Notes                                                                                                                                                        |
| ----------------------- | ------ | ---------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `playerCard`            | GET    | `/development/cards/:enrollmentId`                                     | yes      | values, `suggested` pre-fill (staff), the rendered card, `canAssess`                                                                                         |
| `saveAssessment`        | POST   | `/development/cards/:enrollmentId/assessments`                         | yes      | `playercard.assess` (owner / admin / the team's coaches); optimistic `version`; applies approved suggestions; `card-updated`                                 |
| `playerCardSettings`    | GET    | `/development/player-card/settings`                                    | yes      | any member; `canManage` = `settings.tenant.edit`                                                                                                             |
| `savePlayerCardSettings`| PUT    | `/development/player-card/settings`                                    | yes      | `settings.tenant.edit`; `hideNumbersUnderAge` 5–18 or null (Settings Service key `development.hideNumbersUnderAge`, -1 = never; goals read it too; former `card_settings` is the read-only fallback until `moveDevelopmentToRegistry`)                                                    |
| `playerCardExtras`      | GET    | `/development/athletes/:athleteId/card-extras`                         | yes      | `numbersHidden` decided here from age; special cards; portrait with photo consent applied                                                                    |
| `awardSpecialCard`      | POST   | `/development/athletes/:athleteId/card-specials`                       | yes      | the athlete's coaches / `awards.issue`; domain-validated title                                                                                               |
| `setCardPhoto`          | PUT    | `/development/athletes/:athleteId/card-photo`                          | yes      | the athlete's coaches (`playercard.assess`) or guardians, only with photo consent; `null` removes; audit records the change, never the ref                    |
| `athleteAssessments`    | GET    | `/development/athletes/:athleteId/assessments`                         | yes      | notes for staff only                                                                                                                                         |
| `developmentOverview`   | GET    | `/development/overview`                                                | yes      | staff only (`teams.view`); skills per category (`skillSummary`) over active athletes on covered teams, coverage counts, latest 8 assessments without notes |
| `cardHistoryOf`         | GET    | `/development/athletes/:athleteId/card-history`                        | yes      | one card per season (`?sportKey`), evolution flagged                                                                                                         |
| `testBattery`           | GET    | `/development/teams/:teamId/battery`                                   | yes      | staff over the team                                                                                                                                          |
| `testSessions`          | GET    | `/development/test-sessions`                                           | yes      | `?teamId`                                                                                                                                                    |
| `testSession`           | GET    | `/development/test-sessions/:id`                                       | yes      |                                                                                                                                                              |
| `recordTestResults`     | POST   | `/development/test-results`                                            | yes      | bulk + atomic; `development.tests.record` (own teams); PBs → suggestions                                                                                     |
| `teamTestBoard`         | GET    | `/development/teams/:teamId/test-board`                                | yes      | latest, percentile, band, trend                                                                                                                              |
| `athletePerformance`    | GET    | `/development/athletes/:athleteId/performance`                         | yes      | staff over a placement, a guardian, the athlete                                                                                                              |
| `normTable`             | GET    | `/development/norms/:testKey`                                          | yes      |                                                                                                                                                              |
| `pbSuggestions`         | GET    | `/development/suggestions`                                             | yes      | staff only (families never see drafts)                                                                                                                       |
| `decidePbSuggestion`    | PUT    | `/development/suggestions/:suggestionId/decision`                      | yes      | `development.pb.approve`; approve never writes the card; `aborted` if the card moved; reject needs a note                                                    |
| `pathways`              | GET    | `/development/pathways`                                                | yes      | staff                                                                                                                                                        |
| `pathwayBoard`          | GET    | `/development/pathways/:id/board`                                      | yes      | candidates + evaluation (missing data never passes)                                                                                                          |
| `savePathway`           | POST   | `/development/pathways`                                                | yes      | `development.pathways.manage`                                                                                                                                |
| `recommendForPromotion` | PUT    | `/development/pathways/:pathwayId/recommendations`                     | yes      | the athlete's coaches                                                                                                                                        |
| `promoteAthlete`        | POST   | `/development/pathways/:pathwayId/promotions`                          | yes      | opens a transfer through `people.requestTransfer`; unmet criteria need an override                                                                           |
| `scoutingOverview`      | GET    | `/development/scouting`                                                | yes      | restricted: `scouting.read` / `scouting.panel`                                                                                                               |
| `scoutingNotes`         | GET    | `/development/scouting/notes?kind&id`                                  | yes      | `canReadScoutingNote` on every read                                                                                                                          |
| `addScoutingNote`       | POST   | `/development/scouting/notes`                                          | yes      | `scouting.write`; panel-only notes for panel members; body never audited                                                                                     |
| `saveProspect`          | POST   | `/development/scouting/prospects`                                      | yes      | year of birth only                                                                                                                                           |
| `saveWatchList`         | POST   | `/development/scouting/watch-lists`                                    | yes      | owner renames / shares                                                                                                                                       |
| `setWatchListEntry`     | PUT    | `/development/scouting/watch-lists/:watchListId/entries`               | yes      |                                                                                                                                                              |
| `inviteProspectToTrial` | POST   | `/development/scouting/prospects/:prospectId/invite`                   | yes      | creates a CRM lead through `people.createLead` when the caller may                                                                                           |
| `awardTemplates`        | GET    | `/development/award-templates`                                         | yes      | staff                                                                                                                                                        |
| `saveAwardTemplate`     | POST   | `/development/award-templates`                                         | yes      | `awards.manage`                                                                                                                                              |
| `awards`                | GET    | `/development/awards`                                                  | yes      | families: live awards of their children                                                                                                                      |
| `issueAward`            | POST   | `/development/awards`                                                  | yes      | `awards.issue` (own teams); progressions forward only; once per period; `award-issued`                                                                       |
| `revokeAward`           | PUT    | `/development/awards/:awardId/revoke`                                  | yes      | `awards.manage`                                                                                                                                              |
| `shareAward`            | GET    | `/development/awards/:awardId/share`                                   | yes      | minors: photo consent, first name only (`failed_precondition` otherwise)                                                                                     |
| `createShareLink`       | POST   | `/development/shares`                                                  | yes      | a public link to a card / award / achieved goal; snapshot built here (minor: "Omar K.", no location); consent; a minor can't share their own; 30 days (1–90) |
| `revokeShareLinkByBody` | POST   | `/development/shares/revoke`                                           | yes      | the creator or `awards.manage` over the athlete; idempotent; the token in the body (trace leak f2; the legacy `PUT /development/shares/:token/revoke`, `revokeShareLink`, ends 2026-12-15) |
| `publicShareView`       | POST   | `/public/shares/view`                                                  | **none** | PUBLIC BY DESIGN (the landing's `/s/<token>`): the token in the body; the snapshot, or `null` for unknown / expired / revoked (the legacy `GET /public/shares/:token`, `publicShare`, answers only `null` and ends 2026-12-15) |
| `athleteGoals`          | GET    | `/development/athletes/:athleteId/goals`                               | yes      | goals: the athlete, their guardians, `goals.view` staff; bars only (no numbers) for families under `hideNumbersUnderAge`                                     |
| `goal`                  | GET    | `/development/goals/:goalId`                                           | yes      | detail: history, check-ins, cheers, timeline                                                                                                                 |
| `goalOptions`           | GET    | `/development/athletes/:athleteId/goal-options`                        | yes      | what the create / propose sheet offers; `startsAs` active (coach) or proposed; wearable metrics (`wearable.*`) once the athlete has a reading                |
| `teamGoals`             | GET    | `/development/goals-overview`                                          | yes      | staff: counts by status, proposals, behind, due soon (`?teamId`)                                                                                             |
| `createGoal`            | POST   | `/development/goals`                                                   | yes      | `goals.manage` (own teams) → active, at the limit; `goals.propose` (self; guardians of under-12s) → proposed; `goal-proposed`                                |
| `decideGoal`            | PUT    | `/development/goals/:goalId/decision`                                  | yes      | approve (limit) / decline (reason); `goal-status-changed`                                                                                                    |
| `checkInGoal`           | POST   | `/development/goals/:goalId/check-ins`                                 | yes      | the athlete or a coach; may auto-achieve; up to 3 `photoFileIds` (own `goal_photo` uploads, attached to the check-in; a minor's only with photo consent; signed per read)       |
| `cheerGoal`             | POST   | `/development/goals/:goalId/cheers`                                    | yes      | guardians only, ≤ 140 chars; `goal-cheered`                                                                                                                  |
| `athleteNotes`          | GET    | `/development/athletes/:athleteId/notes`                               | yes      | coach notes: staff on the note's team see all; the family sees `family` only; cursor                                                                          |
| `coachNotes`            | GET    | `/development/notes`                                                   | yes      | the coach's feed across covered teams (`?teamId=`); cursor                                                                                                    |
| `addCoachNote`          | POST   | `/development/athletes/:athleteId/notes`                               | yes      | `playercard.assess` on the team; `family` → `coach-note-shared`                                                                                               |
| `setCoachNoteVisibility`| PUT    | `/development/notes/:noteId/visibility`                                | yes      | author or the team's coaches; idempotent; → `family` publishes `coach-note-shared`                                                                            |
| `confirmMilestone`      | PUT    | `/development/goals/:goalId/confirm`                                   | yes      | coach → achieved + "Goal achieved" award; `goal-achieved`                                                                                                    |
| `extendGoal`            | PUT    | `/development/goals/:goalId/extend`                                    | yes      | active / missed → active with a later due date                                                                                                               |
| `dropGoal`              | PUT    | `/development/goals/:goalId/drop`                                      | yes      | reason required                                                                                                                                              |
| `goalSettings`          | GET    | `/development/settings/goals`                                          | yes      | the active-goal limit                                                                                                                                        |
| `saveGoalSettings`      | PUT    | `/development/settings/goals`                                          | yes      | `goals.settings` (owner / admin), 1–10                                                                                                                       |
| `runGoalsDaily`         | POST   | `/internal/development/goals/run`                                      | internal | the daily job (cron `development-goals-daily`, 03:30): achieve met, miss past-due, `goal-due-soon` once                                                      |
| `seedGoals`             | POST   | `/dev/seed-goals`                                                      | none     | local only: demo goals for seeded academies (`pnpm seed:dev` calls it)                                                                                       |
| `recordGalaTimes`       | POST   | `/internal/development/gala-times`                                     | internal | competition, under the caller's auth → PBs                                                                                                                   |
| `proposeCardSuggestion` | POST   | `/internal/development/card-suggestions`                               | internal | a measured-data proposal into the queue                                                                                                                      |
| `ingestWearableSession` | POST   | `/internal/development/ingest/wearable-session`                        | internal | the `wearable-session-imported` payload (backfill / tests); also records goal-metric readings and settles goals                                                                                                   |
| `termReviewInternal`    | POST   | `/internal/development/term-review`                                    | internal | reports' term review (row 2.33): card change, goals set / achieved, standing awards and family-visible coach notes for one athlete and range |
| `sync*`                 | POST   | `/internal/development/{teams,athletes,enrollments,guardians,academy}` | internal | read-model backfill (no auth; the caller names the tenant)                                                                                                   |

**Events.** Publishes `card-updated` v1 (an assessment saved values — people may mirror them
onto `enrollments.attributes`), `award-issued` v1 (issued / revoked), the goal events
`goal-proposed`, `goal-status-changed`, `goal-achieved`, `goal-due-soon` and `goal-cheered`
(all v1, carrying the athlete's login and the team's coaches as the audience; notifications
adds guardians) `coach-note-shared` v1 (a coach note became family-visible; notifications tells the guardians with a ≤ 90-char preview) and `audit-recorded`. Team read models keep the team's coach user ids and the
season end (from `team-changed` / `season-changed`) for goals.

**Goals.** Rules are `@academorix/domain`'s `development/goals`. Only `settleGoals` achieves or
misses a goal automatically — after a check-in, a test result (`recordTestResults`), an
assessment (`saveAssessment`), a register (`attendance-submitted`) and in the daily job — and
every achievement grants the "Goal achieved" award (the template is created on first use; no
`award-issued` is published for it, so families aren't told twice). Automatic transitions are
audited as the `Goals` system actor. `known_tenants` (global, ids only) is what the job iterates.
Subscribes to `athlete-registered`, `enrollment-changed`, `guardian-linked` (people),
`attendance-submitted` (attendance: pathway attendance %), `wearable-session-imported`
(wearables: `suggestAttributeDeltas` → pending suggestions) and `scope-changed` (moves).

**Share links.** `createShareLink` builds a `ShareSnapshot` server-side from the owning record
(the card's overall — hidden under the academy's `hideNumbersUnderAge`; the award's name, level and
period; an achieved goal's title) with `@academorix/domain`'s `development/shares` rules
(`publicShareName`, `shareAccentOf`, `shareTtlDays`, `shareUrl`) and the player card's consent rule.
The full name and the academy's name appear only on an adult athlete's own share; anyone else's
share of an athlete is first name + last initial. The token (32 random bytes, base64url) is returned
once; `shares` keeps its SHA-256 and the snapshot (tenant-owned, RLS), and the global
`share_tokens` (hash, share id, tenant, expiry, revocation — no PII) resolves a public token to its
tenant, like scheduling's `feed_tokens`. `url` is `${siteUrl}/s/<token>` (`/ar/s/…` for
Arabic; `siteUrl` per environment in `lib/env-config.ts`, config, not a secret). `match` shares answer
`failed_precondition` until the competition service serves them. Audited as `share_link.created` /
`share_link.revoked` (ids, kind, expiry only).

**Decision recorded here:** approving any suggestion (PB, gala, wearable) never writes a
rating — it pre-fills the coach's assessment (`suggested`), and saving that assessment applies
it (`appliedAt`). The fixture adapter wrote the rating on approval for PBs; the backend
follows the domain's `approvedSuggestionValues` rule for every source.

## Real-time profiles (Match Day, plan ai-full-scope §16)

`match-stats.ts` subscribes to competition's `match-events` (ids + kind) while
`match.realtimeProfiles` is on for the academy. Each message reads the fixture's log through
`competition.matchFacts` and recomputes `athlete_match_stats` for it (so a redelivery or a void
never double counts), then the season totals in `athlete_season_stats`. At the confirmed full time
the milestones (first goal, tenth appearance, hat-trick) become awards (`grantMilestoneAward`,
the academy's template per milestone) once each (`milestone_awards`), published as `award-issued`
with `celebration: true`. The PlayerCard extras (`season`) carry the totals; a `player_card` live
notice refreshes open cards. Flag off: the handler returns without reading anything.

## Wearable suggestions (OPS, 2026-10-03)

`GET /development/wearable-suggestions` (`attributeSuggestions`): Footbar suggestions with their
evidence (`card_suggestions.evidence`, migration 5 — aggregates only) for coaches and console staff.
Decisions use `PUT /development/suggestions/:id/decision`. `updateAttributes` is served by
`saveAssessment` (development is the one writer of attributes).

## Gradings, automatic awards and certificate export (row 2.34)

`api-gradings.ts`: a grading session tests a graded team's students for their next grade
(`gradeLadder(sportKey)` — any sport whose card config names an ordered `grade` attribute).
`gradings` / `grading` (staff over the team), `gradingReadiness` (`GET
/development/teams/:teamId/grading-readiness`, the "ready to grade" list from `belts.ts`),
`athleteGradings` (staff and the family; notes for staff only), `createGrading`, `updateGrading`
(rename, enter / take out students), `recordGradingResult`, `completeGrading`, `cancelGrading`
(`playercard.assess` on the team). A pass writes the card like an assessment (next grade, zero
stripes, history row, `card-updated`), issues the "Grading passed" certificate (made per sport on
first use) and fires `grade_passed` rules; it is final. Tables `grading_sessions`,
`grading_candidates` (migration 13, RLS ENABLE + FORCE).

`auto-awards.ts`: award templates carry an optional `autoRule` (`attendance_streak` every N
sessions in a row, `goal_achieved`, `grade_passed` any / one grade). The register subscription,
the `goal-achieved` subscription and a passed grading issue them; each grant carries the trigger's
key (`awards.auto_key`, unique per template and athlete), so redelivery grants nothing twice.
Streaks fire only on the register that completes them (turning a rule on never back-fills).
Automatic grants have no issuing person (`issued_by` null, "Automatic").

`exportCertificatesPdf` (`POST /development/awards/certificates/pdf`): live certificates as one
printable PDF (one landscape page each, `pdf/certificates-pdf.tsx`, brand fonts), for award
managers or the coaches of each award's team; at most 200, built in memory, audited as
`award.certificates_exported` (count only). An academy with its own branding gets its letterhead
at the head of each page (spec 057 V.19, ACA-2517): logo, name and a rule in its band colour,
read from tenancy `brandingFor` through the invoice's `letterheadOf` / `letterheadLogo`; without
branding, or when the read fails, the page keeps its plain academy name line.
