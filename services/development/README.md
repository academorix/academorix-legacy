# development

The player card (current values per placement + an append-only assessment history, one card
per season), performance tests (bulk atomic results, coded norms, PB detection), the card
suggestion queue (PBs, gala times, wearable data — coach approval, applied only when an
assessment is saved), pathways (promotion opens a transfer in people), scouting (restricted)
and awards / certificates (the minors consent rule). Rules live in `@academorix/domain`
(`development/*`, `player-card`, `wearables`); this service maps them onto rows.

| Endpoint                | Method | Path                                                                   | Auth     | Notes                                                                                                                        |
| ----------------------- | ------ | ---------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `playerCard`            | GET    | `/development/cards/:enrollmentId`                                     | yes      | values, `suggested` pre-fill (staff), the rendered card, `canAssess`                                                         |
| `saveAssessment`        | POST   | `/development/cards/:enrollmentId/assessments`                         | yes      | `playercard.assess` (owner / admin / the team's coaches); optimistic `version`; applies approved suggestions; `card-updated` |
| `athleteAssessments`    | GET    | `/development/athletes/:athleteId/assessments`                         | yes      | notes for staff only                                                                                                         |
| `cardHistoryOf`         | GET    | `/development/athletes/:athleteId/card-history`                        | yes      | one card per season (`?sportKey`), evolution flagged                                                                         |
| `testBattery`           | GET    | `/development/teams/:teamId/battery`                                   | yes      | staff over the team                                                                                                          |
| `testSessions`          | GET    | `/development/test-sessions`                                           | yes      | `?teamId`                                                                                                                    |
| `testSession`           | GET    | `/development/test-sessions/:id`                                       | yes      |                                                                                                                              |
| `recordTestResults`     | POST   | `/development/test-results`                                            | yes      | bulk + atomic; `development.tests.record` (own teams); PBs → suggestions                                                     |
| `teamTestBoard`         | GET    | `/development/teams/:teamId/test-board`                                | yes      | latest, percentile, band, trend                                                                                              |
| `athletePerformance`    | GET    | `/development/athletes/:athleteId/performance`                         | yes      | staff over a placement, a guardian, the athlete                                                                              |
| `normTable`             | GET    | `/development/norms/:testKey`                                          | yes      |                                                                                                                              |
| `pbSuggestions`         | GET    | `/development/suggestions`                                             | yes      | staff only (families never see drafts)                                                                                       |
| `decidePbSuggestion`    | PUT    | `/development/suggestions/:suggestionId/decision`                      | yes      | `development.pb.approve`; approve never writes the card; `aborted` if the card moved; reject needs a note                    |
| `pathways`              | GET    | `/development/pathways`                                                | yes      | staff                                                                                                                        |
| `pathwayBoard`          | GET    | `/development/pathways/:id/board`                                      | yes      | candidates + evaluation (missing data never passes)                                                                          |
| `savePathway`           | POST   | `/development/pathways`                                                | yes      | `development.pathways.manage`                                                                                                |
| `recommendForPromotion` | PUT    | `/development/pathways/:pathwayId/recommendations`                     | yes      | the athlete's coaches                                                                                                        |
| `promoteAthlete`        | POST   | `/development/pathways/:pathwayId/promotions`                          | yes      | opens a transfer through `people.requestTransfer`; unmet criteria need an override                                           |
| `scoutingOverview`      | GET    | `/development/scouting`                                                | yes      | restricted: `scouting.read` / `scouting.panel`                                                                               |
| `scoutingNotes`         | GET    | `/development/scouting/notes?kind&id`                                  | yes      | `canReadScoutingNote` on every read                                                                                          |
| `addScoutingNote`       | POST   | `/development/scouting/notes`                                          | yes      | `scouting.write`; panel-only notes for panel members; body never audited                                                     |
| `saveProspect`          | POST   | `/development/scouting/prospects`                                      | yes      | year of birth only                                                                                                           |
| `saveWatchList`         | POST   | `/development/scouting/watch-lists`                                    | yes      | owner renames / shares                                                                                                       |
| `setWatchListEntry`     | PUT    | `/development/scouting/watch-lists/:watchListId/entries`               | yes      |                                                                                                                              |
| `inviteProspectToTrial` | POST   | `/development/scouting/prospects/:prospectId/invite`                   | yes      | creates a CRM lead through `people.createLead` when the caller may                                                           |
| `awardTemplates`        | GET    | `/development/award-templates`                                         | yes      | staff                                                                                                                        |
| `saveAwardTemplate`     | POST   | `/development/award-templates`                                         | yes      | `awards.manage`                                                                                                              |
| `awards`                | GET    | `/development/awards`                                                  | yes      | families: live awards of their children                                                                                      |
| `issueAward`            | POST   | `/development/awards`                                                  | yes      | `awards.issue` (own teams); progressions forward only; once per period; `award-issued`                                       |
| `revokeAward`           | PUT    | `/development/awards/:awardId/revoke`                                  | yes      | `awards.manage`                                                                                                              |
| `shareAward`            | GET    | `/development/awards/:awardId/share`                                   | yes      | minors: photo consent, first name only (`failed_precondition` otherwise)                                                     |
| `recordGalaTimes`       | POST   | `/internal/development/gala-times`                                     | internal | competition, under the caller's auth → PBs                                                                                   |
| `proposeCardSuggestion` | POST   | `/internal/development/card-suggestions`                               | internal | a measured-data proposal into the queue                                                                                      |
| `ingestWearableSession` | POST   | `/internal/development/ingest/wearable-session`                        | internal | the `wearable-session-imported` payload (backfill / tests)                                                                   |
| `sync*`                 | POST   | `/internal/development/{teams,athletes,enrollments,guardians,academy}` | internal | read-model backfill (no auth; the caller names the tenant)                                                                   |

**Events.** Publishes `card-updated` v1 (an assessment saved values — people may mirror them
onto `enrollments.attributes`), `award-issued` v1 (issued / revoked) and `audit-recorded`.
Subscribes to `athlete-registered`, `enrollment-changed`, `guardian-linked` (people),
`attendance-submitted` (attendance: pathway attendance %), `wearable-session-imported`
(wearables: `suggestAttributeDeltas` → pending suggestions) and `scope-changed` (moves).

**Decision recorded here:** approving any suggestion (PB, gala, wearable) never writes a
rating — it pre-fills the coach's assessment (`suggested`), and saving that assessment applies
it (`appliedAt`). The fixture adapter wrote the rating on approval for PBs; the backend
follows the domain's `approvedSuggestionValues` rule for every source.
