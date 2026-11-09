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

## PII

| Data                                          | Table                      | Class    | Notes                                                                                                     |
| --------------------------------------------- | -------------------------- | -------- | --------------------------------------------------------------------------------------------------------- |
| Athlete ids on boards / lineups, token labels | `studio_boards`, `lineups` | pii      | labels are short names ("Adam H."); shown to the team's staff and, when shared, to the athlete / guardian |
| Coach notes to a player                       | `studio_boards.content`    | internal | shown to that athlete in "My role" when shared                                                            |
| Medical status + coach-safe note              | `athlete_medical_status`   | special  | status words only (available / injured / cleared), from medical's event                                   |
| Live Board document (Yjs state of the same board content) | `board_documents`          | pii      | same audience as the board; written only by `saveStudioBoardDocument` (merge), ≤ 512 KiB                  |
| Shot & event map tags (athlete, session, kind, court position, result, time) — performance data of a minor | `map_events` | pii | the athlete's coaches (`studio.use` on the team), console staff, the athlete and guardians (live tags only); never marketing; undo voids; kept `studio.eventMaps.retentionMonths` (default 24, 3–84), then hard-deleted nightly with voided rows by `retention.ts` (cron in `jobs.ts`); erased with the academy (row 12.24) |
| Saved formations (tenant-defined slot layouts: name, sport, slots) | `studio_formations` | internal | the academy's own content, no personal data; removed with the academy by tenant erasure |
| Studio AI prompt: element ids, kinds, roles, positions, token labels + the coach's instruction | memory only (`ai.ts` → `ai.generate`) | pii | redacted and metered by platform/ai, never stored; no notes, athlete ids or medical status are sent; the proposal is a preview — nothing is saved until the coach applies and saves |
| Editor display name in `studio-record-changed` | event (in transit)          | pii      | forwarded by presence to Members admitted to the record's Room                                          |
| Batch audit (`studio_board.batch_committed`: batch name, op counts, element ids) | audit event | internal | ids and counts only; element ids never carry a name |
