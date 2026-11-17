<!--
Academorix file contract:
Purpose: what the verification module of platform/verification is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# verification

A module of the platform/verification service.

## What it holds

- actions: 2 files
- queries: 2 files

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `appealCase` | action | `POST /verification/cases/:id/appeal` | `member` |
| `recordConsent` | action | `POST /verification/cases/:id/consent` | `member` |
| `getCase` | query | `GET /verification/cases/:id` | `member` |
| `myCases` | query | `GET /verification/mine` | `member` |

The table lists the endpoints declared in this module's per-action files. An endpoint declared by a hand-written file stays at the service root (Encore names a client type by the directory that declares it): see the service's `README.md`.

## Personal data (PII)

No row of the service's `AGENTS.md` PII table is assigned to this module by its map; see that table for the service as a whole.
