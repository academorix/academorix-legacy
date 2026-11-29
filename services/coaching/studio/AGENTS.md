# studio — agent notes

- Board content is a versioned document: validate every save with `parseBoardContent`
  (migrations live in `migrateBoardContent`); a breaking change bumps `BOARD_SCHEMA_VERSION`.
- Nothing is deleted — archive. Archiving a plan / lineup detaches it from its session.
- The session link lives on the scheduling event; always change it through
  `scheduling.setSessionStudio` (studio's `linkEvent`), never by writing scheduling's data.
- Optimistic locking on boards, drills, plans and lineups: an update without `version` is
  `invalid_argument`, a stale one `aborted`.
- Medical data is the coach-safe status only; never store or show clinical detail.
- Operation batches (row 12.11) reach the audit log as `studio_board.batch_committed`, one per
  batch, deduplicated per board + batch id. `cleanSummaries` is the gate: fixed names
  (`BATCH_NAMES`), op-type counts and element ids only — never a label, note or name — and the
  actor is always the caller. Saves carry them (`batches`); Live Boards report them through
  `recordStudioBoardBatches`.
- `studioRecordReaders` evaluates *other* users' grants (from iam) for Activity mentions on a
  board: read access only, never edit, capped at 300 users per call.
- Stylised avatars (row 12.25): `studioSquad` adds each player's `avatarFileId` from development's
  `cardAvatarRendersInternal`, which answers only while photo consent stands; never cache or copy
  it onto a board (a token stores the athlete id, the client signs the render per viewer). A
  withdrawal deletes the files, so a board falls back to the plain token.
- Studio props (row 12.25, `props.ts`): a reference image of an object (`studio_prop_image`, the
  caller's own clean upload) → the prop provider → a GLB in platform/files (`studio_prop_model`).
  Only the local fake provider exists; a real one goes behind its own `secret()` read through
  `readAppSecret`. Props are archived, never deleted; a placed prop is board equipment with a
  `prop` ref (id, name, image file id) and falls back to its equipment glyph.

- Staff-only notes (ACA-1463): `NoteSchema.staffOnly`. `myRole` answers `athleteBoardView(content)`,
  which drops every staff-only note with its step positions and patches; nothing staff-only reaches
  an athlete or a guardian. A board's `origin` is `studio` or `video` (opened from a match video
  moment, `video-analysis/moment.ts`); a `video` board is never shared with athletes (the save
  refuses `studio_video_board_stays_with_staff`).
- Board context: `studioBoard` answers `plan`, the session plan a drill's board belongs to
  (`boardPlanContext`: next session, else last, else edited last), read as the caller.
- Formations are archived through `archiveStudioItem` (kind `formation`), never deleted; lineups keep
  their pinned version. Usage counts (`usedInLineups`, a drill's `usedInPlans`) are counted from live
  rows per read, never stored.

- Session drafts (`session-draft.ts`, `POST /studio/ai/session-draft`, `ai.studio.sessionDraft`;
  `not_found` while off): for the team's coaches only (`canEditTeam`). The model sees the sport's
  Studio config, the age group, a count of athletes, goal titles of athletes with AI consent
  (`safety.aiConsents`; no names, health / safeguarding words dropped) and the last three plans'
  block titles and minutes. Never a name, medical or safeguarding data. Each drill's ops go through
  `applyAiOps` and come back as a proposal with source `ai`; nothing is saved. Metered once as
  `studio.session-draft` (idempotent). Keep runs `keepAiDraft` in the editor (acceptProposal: one
  batch, source `ai`, the normal versioned save; the batch audit carries ids and counts).

- Zone instructions and step starters (R1-90, ACA-1463): `ZoneSchema.instruction` (≤ 120) and
  `audience` (`team` | `players` with `players` token ids), `FrameSchema.starterTokenId` and `cue`
  (≤ 80), board-level `showCues`. All optional (no schema bump); `parseBoardContent` refuses a
  chosen-players zone with nobody chosen, players on a whole-team zone, an opponent / ball / coach as
  a zone's player, and a step starting with the ball at the ball or a coach. A Live Board merge runs
  `repairZoneAssignments` first (collab `repairMerged`) so concurrent edits never block a persist.
- Season plan (rows 32-34, `season.ts`, `studio_season_plans`): one row per team + season key
  (Schedule's season id, or `dates:<startsOn>`); phases over Monday-first weeks (a week in one phase)
  and a theme / note per week (domain `season-plan.ts`). Season dates, breaks and the time zone come
  from Schedule's calendar (`scheduleCalendar`), sessions from `sessionsBetween`; plans attached to
  those sessions are placed on their academy-local day. Read: the team's readers; write: its editors;
  `version` 0 before the first save, edits serialised per team + season (advisory lock). Audit
  `studio_season_plan.saved` records the phase id or week keys, never the words.
- Version history (row 5, `versions.ts`, `studio_board_versions`): every save, Live Board
  projection (one coach's live edits fold into one row per 10 minutes) and restore keeps the board
  as it left it; the first save after history existed also keeps the version before it. Newest 200
  per board. Readers list / open; editors restore (a new version; athletes no longer on the roster
  are unlinked from their tokens). Audit `studio_board.restored`: version numbers + element ids.
- Studio AI proposals: each op may carry a `reason` (≤ 120, trimmed by `trimAiReasons`, never a
  name); the answer carries the credits line (`credits`, `remaining`, `allowance`, `nearCap`) from
  `ai.turnCredits` for the call — from the ledger, never the model; null while token pricing is off.
- Plan groups and coaches (row 26): `PlanContent.groups` (name, `coachStaffId`, `athleteIds`) and a
  block's `groupIds`, checked on save by `planGroupProblem` against Schedule's team (roster, coach
  staff ids). A save without `groups` keeps the stored ones (same team). `studioPlanStaff` reads the
  coaches and players' short names per request from Schedule's team read (no new store);
  `sendStudioPlanToCoaches` starts one Messages conversation (direct or group) with the team's other
  coaches as the caller through `messaging.startThread` / `startGroup` — the body (`planShareMessage`)
  counts each group's players and never names a child. Audit `session_plan.sent_to_coaches`: counts
  and the thread id.
- Plan change notes (`session_plans.change_notes`, CTO 28 Nov): a save without `groups` that prunes
  someone (`prunedFromPlanGroups` of the kept groups) adds one `PlanChangeNote` (newest first, 20
  kept): "Removed from groups: <names> (left the squad)" and / or "<coach> no longer coaches this
  team", the ids beside the names. Names are read at save time (Schedule's team read across the
  academy, then `people.athleteSummaries` / `tenancy.staffDirectory`; unnamed → "a player" / "a
  coach"). Only `planView` answers them (the plan's readers); never in `planShareMessage`, a
  notification, analytics or the audit body — `session_plan.saved` adds the two counts. A save that
  prunes no one writes none.

## PII

| Data                                          | Table                      | Class    | Notes                                                                                                     |
| --------------------------------------------- | -------------------------- | -------- | --------------------------------------------------------------------------------------------------------- |
| Athlete ids on boards / lineups, token labels | `studio_boards`, `lineups` | pii      | labels are short names ("Adam H."); shown to the team's staff and, when shared, to the athlete / guardian |
| Coach notes to a player                       | `studio_boards.content`    | internal | shown to that athlete in "My role" when shared                                                            |
| Medical status + coach-safe note              | `athlete_medical_status`   | special  | status words only (available / injured / cleared), from medical's event                                   |
| Curricula (titles, focus text, drill ids) | `curricula` | internal | no personal data; every coach reads published ones, academy editors write |
| Live Board document (Yjs state of the same board content) | `board_documents`          | pii      | same audience as the board; written only by `saveStudioBoardDocument` (merge), ≤ 512 KiB                  |
| Shot & event map tags (athlete, session, kind, court position, result, time) — performance data of a minor | `map_events` | pii | the athlete's coaches (`studio.use` on the team), console staff, the athlete and guardians (live tags only); never marketing; undo voids; kept `studio.eventMaps.retentionMonths` (default 24, 3–84), then hard-deleted nightly with voided rows by `retention.ts` (cron in `jobs.ts`); erased with the academy (row 12.24) |
| A drill's last editor (user id + display name, "edited by") | `drills.updated_by`, `drills.updated_by_name` | pii | staff names shown to the academy's Studio users; erased with the academy |
| Staff-only board notes | `studio_boards.content` (`notes[].staffOnly`) | internal | the team's staff only; never in My role, a share or an athlete's view |
| Saved formations (tenant-defined slot layouts: name, sport, slots) | `studio_formations` | internal | the academy's own content, no personal data; removed with the academy by tenant erasure |
| Studio AI prompt: element ids, kinds, roles, positions, token labels + the coach's instruction | memory only (`ai.ts` → `ai.generate`) | pii | redacted and metered by platform/ai, never stored; no notes, athlete ids or medical status are sent; the proposal is a preview — nothing is saved until the coach applies and saves |
| Session draft prompt: sport, age group, athlete count, consented athletes' goal titles, last three plans' block titles + minutes, the coach's focus | memory only (`session-draft.ts` → `ai.generate`) | pii | AI-consented athletes only; no names, ids, notes, medical or safeguarding words; nothing stored, the drafts live in the coach's editor until kept |
| Editor display name in `studio-record-changed` | event (in transit)          | pii      | forwarded by presence to Members admitted to the record's Room                                          |
| Batch audit (`studio_board.batch_committed`: batch name, op counts, element ids) | audit event | internal | ids and counts only; element ids never carry a name |
| Squad avatar render id (row 12.25) | none (read per request from development) | pii | only while the athlete's photo consent stands; shown to the team's staff as board tokens, roster pictures and replay figures; signed per viewer; gone on withdrawal |
| Studio props: kind, name, provider ref, image / model file ids, creator | `studio_props` | internal | an object, never a person; the academy's Studio users; archived, never deleted |
| Season plan: phase names, week themes and notes, last editor (user id) | `studio_season_plans` | internal | the team's coaches and console staff; training words, no personal data; erased with the academy |
| Board versions: the board content as each save left it (token labels, athlete ids, notes), editor id + display name | `studio_board_versions` | pii | same audience as the board; newest 200 per board; staff-only notes stay staff-only (My role reads the board, never a version); erased with the academy |
| Plan groups: group names, the coach's staff id, players' athlete ids | `session_plans.content` (`groups`) | pii | the team's staff only (plans are never shared with athletes); names read per request, never stored; a message to the coaches counts players, never names them |
| Plan change notes: who a save pruned from the groups (players' short names + athlete ids, coaches' names + staff ids, time) | `session_plans.change_notes` | pii | the plan's readers only (`studio.use` on the team; never athletes or families); newest 20 kept; never in a message, notification, analytics or the audit body (counts only); erased with the academy |
