<!--
Academorix file contract:
Purpose: what the planning module of coaching/studio is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# planning

What happens in a session: session plans, match-day lineups, tenant-defined formations, the link to the scheduling session, archiving and the athletes' own My role view with the coach-safe medical status.

## What it holds

- actions: 1 file

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `sessions` | action |  |  |

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Athlete ids on boards / lineups, token labels | `studio_boards`, `lineups` | pii      | labels are short names ("Adam H."); shown to the team's staff and, when shared, to the athlete / guardian |

| Coach notes to a player                       | `studio_boards.content`    | internal | shown to that athlete in "My role" when shared                                                            |

| Medical status + coach-safe note              | `athlete_medical_status`   | special  | status words only (available / injured / cleared), from medical's event                                   |

| Saved formations (tenant-defined slot layouts: name, sport, slots) | `studio_formations` | internal | the academy's own content, no personal data; removed with the academy by tenant erasure |
