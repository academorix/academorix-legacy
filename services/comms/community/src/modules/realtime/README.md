<!--
Academorix file contract:
Purpose: what the realtime module of comms/community is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# realtime

The ids-only community stream (GET /community/stream): per-connection viewer snapshot, the hub that decides who hears which notice with the same visibility rule as the lists, the notice builders, and the community-fanout topic with its relay subscription.

## What it holds

- queries: 1 file
- events: 1 file
- listeners: 1 file
- functions: 1 file

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `community-stream` | query |  |  |

## Personal data (PII)

No row of the service's `AGENTS.md` PII table is assigned to this module by its map; see that table for the service as a whole.
