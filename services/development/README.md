# development

The player card (current values per placement + an append-only assessment history, one card
per season), performance tests (bulk atomic results, coded norms, PB detection), the card
suggestion queue (PBs, gala times, wearable data — coach approval, applied only when an
assessment is saved), pathways (promotion opens a transfer in people), scouting (restricted)
and awards / certificates (the minors consent rule). Rules live in `@academorix/domain`
(`development/*`, `player-card`, `wearables`); this service maps them onto rows.

| Endpoint                | Method | Path                                                                   | Auth     | Notes                                                                                                                         |
| ----------------------- | ------ | ---------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `playerCard`            | GET    | `/development/cards/:enrollmentId`                                     | yes      | values, `suggested` pre-fill (staff), the rendered card, `canAssess`                                                          |
| `saveAssessment`        | POST   | `/development/cards/:enrollmentId/assessments`                         | yes      | `playercard.assess` (owner / admin / the team's coaches); optimistic `version`; applies approved suggestions; `card-updated`  |
| `athleteAssessments`    | GET    | `/development/athletes/:athleteId/assessments`                         | yes      | notes for staff only                                                                                                          |
| `cardHistoryOf`         | GET    | `/development/athletes/:athleteId/card-history`                        | yes      | one card per season (`?sportKey`), evolution flagged                                                                          |
| `testBattery`           | GET    | `/development/teams/:teamId/battery`                                   | yes      | staff over the team                                                                                                           |
| `testSessions`          | GET    | `/development/test-sessions`                                           | yes      | `?teamId`                                                                                                                     |
| `testSession`           | GET    | `/development/test-sessions/:id`                                       | yes      |                                                                                                                               |
| `recordTestResults`     | POST   | `/development/test-results`                                            | yes      | bulk + atomic; `development.tests.record` (own teams); PBs → suggestions                                                      |
| `teamTestBoard`         | GET    | `/development/teams/:teamId/test-board`                                | yes      | latest, percentile, band, trend                                                                                               |
| `athletePerformance`    | GET    | `/development/athletes/:athleteId/performance`                         | yes      | staff over a placement, a guardian, the athlete                                                                               |
| `normTable`             | GET    | `/development/norms/:testKey`                                          | yes      |                                                                                                                               |
| `pbSuggestions`         | GET    | `/development/suggestions`                                             | yes      | staff only (families never see drafts)                                                                                        |
| `decidePbSuggestion`    | PUT    | `/development/suggestions/:suggestionId/decision`                      | yes      | `development.pb.approve`; approve never writes the card; `aborted` if the card moved; reject needs a note                     |
| `pathways`              | GET    | `/development/pathways`                                                | yes      | staff                                                                                                                         |
| `pathwayBoard`          | GET    | `/development/pathways/:id/board`                                      | yes      | candidates + evaluation (missing data never passes)                                                                           |
| `savePathway`           | POST   | `/development/pathways`                                                | yes      | `development.pathways.manage`                                                                                                 |
| `recommendForPromotion` | PUT    | `/development/pathways/:pathwayId/recommendations`                     | yes      | the athlete's coaches                                                                                                         |
| `promoteAthlete`        | POST   | `/development/pathways/:pathwayId/promotions`                          | yes      | opens a transfer through `people.requestTransfer`; unmet criteria need an override                                            |
| `scoutingOverview`      | GET    | `/development/scouting`                                                | yes      | restricted: `scouting.read` / `scouting.panel`                                                                                |
| `scoutingNotes`         | GET    | `/development/scouting/notes?kind&id`                                  | yes      | `canReadScoutingNote` on every read                                                                                           |
| `addScoutingNote`       | POST   | `/development/scouting/notes`                                          | yes      | `scouting.write`; panel-only notes for panel members; body never audited                                                      |
| `saveProspect`          | POST   | `/development/scouting/prospects`                                      | yes      | year of birth only                                                                                                            |
| `saveWatchList`         | POST   | `/development/scouting/watch-lists`                                    | yes      | owner renames / shares                                                                                                        |
| `setWatchListEntry`     | PUT    | `/development/scouting/watch-lists/:watchListId/entries`               | yes      |                                                                                                                               |
| `inviteProspectToTrial` | POST   | `/development/scouting/prospects/:prospectId/invite`                   | yes      | creates a CRM lead through `people.createLead` when the caller may                                                            |
| `awardTemplates`        | GET    | `/development/award-templates`                                         | yes      | staff                                                                                                                         |
| `saveAwardTemplate`     | POST   | `/development/award-templates`                                         | yes      | `awards.manage`                                                                                                               |
| `awards`                | GET    | `/development/awards`                                                  | yes      | families: live awards of their children                                                                                       |
| `issueAward`            | POST   | `/development/awards`                                                  | yes      | `awards.issue` (own teams); progressions forward only; once per period; `award-issued`                                        |
| `revokeAward`           | PUT    | `/development/awards/:awardId/revoke`                                  | yes      | `awards.manage`                                                                                                               |
| `shareAward`            | GET    | `/development/awards/:awardId/share`                                   | yes      | minors: photo consent, first name only (`failed_precondition` otherwise)                                                      |
| `athleteGoals`          | GET    | `/development/athletes/:athleteId/goals`                               | yes      | goals: the athlete, their guardians, `goals.view` staff; bars only (no numbers) for families under `hideNumbersUnderAge`      |
| `goal`                  | GET    | `/development/goals/:goalId`                                           | yes      | detail: history, check-ins, cheers, timeline                                                                                  |
| `goalOptions`           | GET    | `/development/athletes/:athleteId/goal-options`                        | yes      | what the create / propose sheet offers; `startsAs` active (coach) or proposed                                                 |
| `teamGoals`             | GET    | `/development/goals-overview`                                          | yes      | staff: counts by status, proposals, behind, due soon (`?teamId`)                                                              |
| `createGoal`            | POST   | `/development/goals`                                                   | yes      | `goals.manage` (own teams) → active, at the limit; `goals.propose` (self; guardians of under-12s) → proposed; `goal-proposed` |
| `decideGoal`            | PUT    | `/development/goals/:goalId/decision`                                  | yes      | approve (limit) / decline (reason); `goal-status-changed`                                                                     |
| `checkInGoal`           | POST   | `/development/goals/:goalId/check-ins`                                 | yes      | the athlete or a coach; may auto-achieve                                                                                      |
| `cheerGoal`             | POST   | `/development/goals/:goalId/cheers`                                    | yes      | guardians only, ≤ 140 chars; `goal-cheered`                                                                                   |
| `confirmMilestone`      | PUT    | `/development/goals/:goalId/confirm`                                   | yes      | coach → achieved + "Goal achieved" award; `goal-achieved`                                                                     |
| `extendGoal`            | PUT    | `/development/goals/:goalId/extend`                                    | yes      | active / missed → active with a later due date                                                                                |
| `dropGoal`              | PUT    | `/development/goals/:goalId/drop`                                      | yes      | reason required                                                                                                               |
| `goalSettings`          | GET    | `/development/settings/goals`                                          | yes      | the active-goal limit                                                                                                         |
| `saveGoalSettings`      | PUT    | `/development/settings/goals`                                          | yes      | `goals.settings` (owner / admin), 1–10; `hideNumbersUnderAge` mirror                                                          |
| `runGoalsDaily`         | POST   | `/internal/development/goals/run`                                      | internal | the daily job (cron `development-goals-daily`, 03:30): achieve met, miss past-due, `goal-due-soon` once                       |
| `seedGoals`             | POST   | `/dev/seed-goals`                                                      | none     | local only: demo goals for seeded academies (`pnpm seed:dev` calls it)                                                        |
| `recordGalaTimes`       | POST   | `/internal/development/gala-times`                                     | internal | competition, under the caller's auth → PBs                                                                                    |
| `proposeCardSuggestion` | POST   | `/internal/development/card-suggestions`                               | internal | a measured-data proposal into the queue                                                                                       |
| `ingestWearableSession` | POST   | `/internal/development/ingest/wearable-session`                        | internal | the `wearable-session-imported` payload (backfill / tests)                                                                    |
| `sync*`                 | POST   | `/internal/development/{teams,athletes,enrollments,guardians,academy}` | internal | read-model backfill (no auth; the caller names the tenant)                                                                    |

**Events.** Publishes `card-updated` v1 (an assessment saved values — people may mirror them
onto `enrollments.attributes`), `award-issued` v1 (issued / revoked), the goal events
`goal-proposed`, `goal-status-changed`, `goal-achieved`, `goal-due-soon` and `goal-cheered`
(all v1, carrying the athlete's login and the team's coaches as the audience; notifications
adds guardians) and `audit-recorded`. Team read models keep the team's coach user ids and the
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

**Decision recorded here:** approving any suggestion (PB, gala, wearable) never writes a
rating — it pre-fills the coach's assessment (`suggested`), and saving that assessment applies
it (`appliedAt`). The fixture adapter wrote the rating on approval for PBs; the backend
follows the domain's `approvedSuggestionValues` rule for every source.
