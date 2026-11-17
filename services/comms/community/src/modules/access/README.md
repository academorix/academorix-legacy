<!--
Academorix file contract:
Purpose: what the access module of comms/community is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# access

Whether the community may run for the caller: the module-flag gate (30 s cache, fails closed), the release-gate readiness check (moderation contact and a safeguarding lead), the request context (staff, guardian or athlete, age, reach, blocks) and the cached community.* settings read.

## What it holds

- actions: 1 file
- listeners: 1 file
- services: 2 files

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `readiness` | action |  |  |

## Personal data (PII)

No row of the service's `AGENTS.md` PII table is assigned to this module by its map; see that table for the service as a whole.
