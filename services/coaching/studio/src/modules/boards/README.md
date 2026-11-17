<!--
Academorix file contract:
Purpose: what the boards module of coaching/studio is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# boards

Tactics boards and everything that touches a board's content: the versioned board save, the squad and teams a board is built from, Live Board collaboration hooks, the audited operation batches, and the studio-record-changed topic; it also holds the service's entities, shared helpers and demo-data endpoints.

## What it holds

- actions: 3 files
- models: 1 file
- events: 1 file
- services: 2 files

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `collab` | action |  |  |
| `demo-data` | action |  |  |
| `demo-purge` | action |  |  |

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Athlete ids on boards / lineups, token labels | `studio_boards`, `lineups` | pii      | labels are short names ("Adam H."); shown to the team's staff and, when shared, to the athlete / guardian |

| Coach notes to a player                       | `studio_boards.content`    | internal | shown to that athlete in "My role" when shared                                                            |

| Live Board document (Yjs state of the same board content) | `board_documents`          | pii      | same audience as the board; written only by `saveStudioBoardDocument` (merge), ≤ 512 KiB                  |

| Editor display name in `studio-record-changed` | event (in transit)          | pii      | forwarded by presence to Members admitted to the record's Room                                          |

| Batch audit (`studio_board.batch_committed`: batch name, op counts, element ids) | audit event | internal | ids and counts only; element ids never carry a name |

| Squad avatar render id (row 12.25) | none (read per request from development) | pii | only while the athlete's photo consent stands; shown to the team's staff as board tokens, roster pictures and replay figures; signed per viewer; gone on withdrawal |
