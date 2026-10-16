# studio (`services/coaching/studio`)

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
| `saveStudioBoard`                                     | POST             | `/studio/boards`                       | create, or update with `version` (`aborted` when stale); zod-validated; `batches` → one audit event each |
| `recordStudioBoardBatches`                            | POST             | `/studio/boards/:id/batches`           | Live Boards: committed operation batches → audit (editors only)         |
| `studioFormationTemplates` / `saveStudioFormationTemplate` / `archiveStudioFormationTemplate` | GET / POST / PUT | `/studio/formations[/:id/archive]` | saved formations (X.79): own (owner) or academy (`studio.academy.edit`); optimistic lock |
| `studioDrills`                                        | GET              | `/studio/drills`                       | own (private), academy, template                                        |
| `saveStudioDrill`                                     | POST             | `/studio/drills`                       | academy drills need `studio.academy.edit`; templates are read-only      |
| `forkStudioDrill`                                     | POST             | `/studio/drills/:id/fork`              | copies the drill (and its diagram) into the caller's own                |
| `studioPlans` / `studioPlan` / `saveStudioPlan`       | GET / GET / POST | `/studio/plans…`                       | optimistic lock                                                         |
| `studioLineups` / `studioLineup` / `saveStudioLineup` | GET / GET / POST | `/studio/lineups…`                     | squad members only, no duplicates; links its match                      |
| `archiveStudioItem`                                   | PUT              | `/studio/items/:kind/:id/archive`      | never a hard delete; detaches from the session                          |
| `attachToSession`                                     | POST             | `/studio/attach`                       | one plan / lineup per session; `eventId: null` detaches                 |
| `sessionStudio`                                       | GET              | `/studio/sessions/:eventId`            | what's attached + what could be                                         |
| `myRoles` / `myRole`                                  | GET              | `/studio/my-roles[/:id]`               | athletes + guardians: shared boards / lineups they (their child) are on |
| `studioRecordAccess` / `studioBoardDocument` / `saveStudioBoardDocument` | internal | `/internal/studio/…` | spec 047: Room admission; a Live Board's Yjs state (merged, never replaced; re-projects `content`, bumps `version`) |
| `studioRecordReaders`                                 | internal         | `/internal/studio/record-readers`      | which users may read a board (Activity mentions on board comments, X.76) |

**Access.** Read a team's items: `studio.use` on the team node. Edit: `studio.team.edit`
(owner / admin anywhere, coaches own-teams via `allowedOn`). Personal items (no team): the
owner. Athletes and guardians never read Studio directly — only `myRoles` / `myRole`, for
items shared with athletes that name them (children from people's `relationships`).

**Reads from other services.** Teams + rosters: scheduling `teamsInfo`; sessions + RSVP:
scheduling `sessionInfo`; relationships: people. Availability: the `medical-status-changed`
event (status + coach-safe words only) kept in `athlete_medical_status`.

Every write takes an `Idempotency-Key` and publishes `audit-recorded`
(`studio_board.*`, `drill.*`, `session_plan.*`, `lineup.*`, `formation_template.*`).

**Operation layer (row 12.11).** The console editor runs every edit as a named batch
(`@academorix/domain` document.ts: one undo step each; a drag or text edit grows one batch until
sealed; undo / redo are batches too). A save sends the batches committed since the last save as
summaries; studio records one `studio_board.batch_committed` per batch (name, source, op counts,
element ids — `cleanSummaries` refuses anything else) next to `studio_board.saved`, which keeps
its server-derived element diff. While live, the editor reports them through
`recordStudioBoardBatches`. **Formation (X.79).** Board schema v2: `content.formation` holds the
template id (built-in or `frm_…`) and a snapshot of its slots; v1 rows migrate on read
(`storedContent`). Saved templates live in `formation_templates` (`3_formation_templates.up.sql`,
RLS ENABLE + FORCE).

Known gaps: jersey numbers, positions, eligibility and team `level` aren't in scheduling's
team read model yet (shown as null / empty).

Tests: `studio.test.ts` (access, squad + medical, boards, drills, plans / lineups / sessions,
my role, isolation), `operations.test.ts` (batch audit, formation object, templates, board
readers), `isolation.test.ts`, `migrations.test.ts`.

**Collaboration (spec 047).** Board / plan / lineup saves publish `studio-record-changed` v1
(`events.ts`: id, new version, editor's display name — no content); presence turns it into
`record_changed` in the record's Room. `board_documents` holds a Live Board's Yjs state
(`2_board_documents.up.sql`, RLS ENABLE + FORCE); `content` stays the readable projection every
other reader uses, and a single-editor save is folded into the document on the next live open.
