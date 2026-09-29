# studio (`services/studio`)

Coach Studio: tactics boards, drills, session plans and match-day lineups. The Agenda
(scheduling) owns _when / where / who_; Studio owns _what happens inside_. The one link is
attaching a plan or lineup to a session, which sets `sessionPlanId` / `lineupId` on the
scheduling event (`scheduling.setSessionStudio`, internal). Rules come from
`@academorix/domain` (`studio/`: `parseBoardContent` — the versioned zod board schema,
`validateDrillDraft`, `forkDrill`, `PlanContentSchema`, `checkLineup`, `lineupBoard`, `myRole`).

| Endpoint                                              | Method           | Path                                   | Notes                                                                   |
| ----------------------------------------------------- | ---------------- | -------------------------------------- | ----------------------------------------------------------------------- |
| `studioTeams`                                         | GET              | `/studio/teams`                        | coach: their teams; console: every team (`studio.use`)                  |
| `studioSquad`                                         | GET              | `/studio/teams/:teamId/squad?eventId=` | RSVP for the session + coach-safe medical availability                  |
| `studioBoards`                                        | GET              | `/studio/boards?teamId=`               |                                                                         |
| `studioBoard`                                         | GET              | `/studio/boards/:id`                   |                                                                         |
| `saveStudioBoard`                                     | POST             | `/studio/boards`                       | create, or update with `version` (`aborted` when stale); zod-validated  |
| `studioDrills`                                        | GET              | `/studio/drills`                       | own (private), academy, template                                        |
| `saveStudioDrill`                                     | POST             | `/studio/drills`                       | academy drills need `studio.academy.edit`; templates are read-only      |
| `forkStudioDrill`                                     | POST             | `/studio/drills/:id/fork`              | copies the drill (and its diagram) into the caller's own                |
| `studioPlans` / `studioPlan` / `saveStudioPlan`       | GET / GET / POST | `/studio/plans…`                       | optimistic lock                                                         |
| `studioLineups` / `studioLineup` / `saveStudioLineup` | GET / GET / POST | `/studio/lineups…`                     | squad members only, no duplicates; links its match                      |
| `archiveStudioItem`                                   | PUT              | `/studio/items/:kind/:id/archive`      | never a hard delete; detaches from the session                          |
| `attachToSession`                                     | POST             | `/studio/attach`                       | one plan / lineup per session; `eventId: null` detaches                 |
| `sessionStudio`                                       | GET              | `/studio/sessions/:eventId`            | what's attached + what could be                                         |
| `myRoles` / `myRole`                                  | GET              | `/studio/my-roles[/:id]`               | athletes + guardians: shared boards / lineups they (their child) are on |

**Access.** Read a team's items: `studio.use` on the team node. Edit: `studio.team.edit`
(owner / admin anywhere, coaches own-teams via `allowedOn`). Personal items (no team): the
owner. Athletes and guardians never read Studio directly — only `myRoles` / `myRole`, for
items shared with athletes that name them (children from people's `relationships`).

**Reads from other services.** Teams + rosters: scheduling `teamsInfo`; sessions + RSVP:
scheduling `sessionInfo`; relationships: people. Availability: the `medical-status-changed`
event (status + coach-safe words only) kept in `athlete_medical_status`.

Every write takes an `Idempotency-Key` and publishes `audit-recorded`
(`studio_board.*`, `drill.*`, `session_plan.*`, `lineup.*`).

Known gaps: jersey numbers, positions, eligibility and team `level` aren't in scheduling's
team read model yet (shown as null / empty).

Tests: `studio.test.ts` (access, squad + medical, boards, drills, plans / lineups / sessions,
my role, isolation), `migrations.test.ts`.
