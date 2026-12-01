# studio (`services/academorix/coaching/studio`)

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
| `studioDrills`                                        | GET              | `/studio/drills`                       | own (private), academy, template                                        |
| `saveStudioDrill`                                     | POST             | `/studio/drills`                       | academy drills need `studio.academy.edit`; templates are read-only      |
| `forkStudioDrill`                                     | POST             | `/studio/drills/:id/fork`              | copies the drill (and its diagram) into the caller's own                |
| `studioPlans` / `studioPlan` / `saveStudioPlan`       | GET / GET / POST | `/studio/plans…`                       | optimistic lock                                                         |
| `studioLineups` / `studioLineup` / `saveStudioLineup` | GET / GET / POST | `/studio/lineups…`                     | squad members only, no duplicates; links its match                      |
| `studioFormations` / `createStudioFormation` / `updateStudioFormation` | GET / POST / PATCH | `/studio/formations[/:id]` | academy formations (row 2.67): slot count fills the format; an edit is a new version, lineups pin theirs |
| `studioProps` / `createStudioProp` / `archiveStudioProp` | GET / POST / PUT | `/studio/props[/:id/archive]` | Studio props (row 12.25): a picture of an object → prop provider (local fake) → GLB in platform/files; archive by its creator or `studio.academy.edit` |
| `proposeStudioBoardChanges`                           | POST             | `/studio/ai/proposals`                 | Studio AI: one change on the board on screen as typed ops + preview; nothing saved |
| `draftStudioSession`                                  | POST             | `/studio/ai/session-draft`             | `ai.studio.sessionDraft` (`not_found` off): the team's coach only; warm-up, drills, game, cool-down from consented athletes' goals + the last 3 plans, a proposal (source `ai`) per drill; metered `studio.session-draft`; nothing saved |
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
event (status + coach-safe words only) kept in `athlete_medical_status`. Stylised avatars (row
12.25): `studioSquad` asks development's `cardAvatarRendersInternal` for each player's render
id, answered only while photo consent stands; the console signs it per viewer for board tokens,
the roster and replay figures, drawn over the canvas so exports keep the plain token.

Every write takes an `Idempotency-Key` and publishes `audit-recorded`
(`studio_board.*`, `drill.*`, `session_plan.*`, `lineup.*`).

**Operation layer (row 12.11).** The console editor runs every edit as a named batch
(`@academorix/domain` document.ts: one undo step each; a drag or text edit grows one batch until
sealed; undo / redo are batches too). A save sends the batches committed since the last save as
summaries; studio records one `studio_board.batch_committed` per batch (name, source, op counts,
element ids — `cleanSummaries` refuses anything else) next to `studio_board.saved`, which keeps
its server-derived element diff. While live, the editor reports them through
`recordStudioBoardBatches`.

Known gaps: jersey numbers, positions, eligibility and team `level` aren't in scheduling's
team read model yet (shown as null / empty).

Tests: `studio.test.ts` (access, squad + medical, boards, drills, plans / lineups / sessions,
my role, isolation), `formations.test.ts` (academy formations + version pinning), `operations.test.ts`
(batch audit), `props.test.ts` (Studio props: fake provider, checks, archive, tenant isolation),
`migrations.test.ts`.

**Collaboration (spec 047).** Board / plan / lineup saves publish `studio-record-changed` v1
(`events.ts`: id, new version, editor's display name — no content); presence turns it into
`record_changed` in the record's Room. `board_documents` holds a Live Board's Yjs state
(`2_board_documents.up.sql`, RLS ENABLE + FORCE); `content` stays the readable projection every
other reader uses, and a single-editor save is folded into the document on the next live open.

**Shot & event maps (row 12.24).** `event-map.ts`: `tagMapEvent` (two-tap tagging, idempotent),
`voidMapEvent` (undo / redo — sets or clears `voided_at`, nothing deleted), `teamEventMap` and
`athleteEventMap` (events + zone %, per-session trend, heat grid from `@academorix/domain`'s
`sport(key).studio.eventMap`). Table `map_events` (`4_map_events.up.sql`, RLS ENABLE + FORCE).
Tests: `event-map.test.ts`.

**Coach Studio v2 and Academorix AI on Live Boards** (plan §13, ADR 0039; flags
`studio.layout.v2`, `ai.studio.liveParticipant` and `ai.studio.sessionDraft` on in staging, off in
production; v2 goes to production after the v1/v2 board-parity check, ACA-1439). The console
editor gets a new frame (header modes, grouped tool rail with drag and drop, context bar,
session strip, Inspector · Roster · AI · Comments) and a to-scale realistic pitch drawn from
`pitchGeometry` (domain) — the phone paints the same geometry. AI drafts live in the member's
editor (`studio/draft-layer.ts`): a remote change to a drafted element marks the draft "Changed
by <name>, check again" (from studio-sync's `update.from`) and disables Keep; Keep is
`keepAiDraft` (acceptProposal, one batch, source `ai`). The AI shows as a participant through
presence's `agent` frame and its cursor through studio-sync's `aware.ai`.

**Curricula (row 2.34).** `curricula.ts`: the academy's ordered teaching programme for a sport,
optionally narrowed to a level and an age group — units of library drills (`@academorix/domain`
`studio/curriculum`). `studioCurricula` (`?sportKey&teamId`, published only unless academy
editor), `studioCurriculum`, `saveStudioCurriculum` and `archiveStudioCurriculum`
(`studio.academy.edit`, optimistic `version`), `planFromCurriculumUnit` (`POST
/studio/curricula/:id/units/:unitId/plan` — a session plan with one block per drill, for a team the
coach plans for or a personal plan). Table `curricula` (`6_curricula.up.sql`, RLS ENABLE + FORCE).
