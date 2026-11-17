<!--
Academorix file contract:
Purpose: what the event_maps module of coaching/studio is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# event_maps

Shot and event maps: two-tap tagging of events by athlete, session, kind and court position, the team and athlete maps, and the daily retention sweep that hard-deletes events past each academy's window.

## What it holds

- actions: 1 file
- listeners: 1 file

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `retention` | action |  |  |

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Shot & event map tags (athlete, session, kind, court position, result, time) — performance data of a minor | `map_events` | pii | the athlete's coaches (`studio.use` on the team), console staff, the athlete and guardians (live tags only); never marketing; undo voids; kept `studio.eventMaps.retentionMonths` (default 24, 3–84), then hard-deleted nightly with voided rows by `retention.ts` (cron in `jobs.ts`); erased with the academy (row 12.24) |
