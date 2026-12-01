<!--
Academorix file contract:
Purpose: what the wearables module of academorix/wearables is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by packages/academorix/cli/src/core/scripts/structure/module-readmes.script.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md (section 3).
-->

# wearables

The Footbar integration: consent and PKCE connect with sealed tokens and single-flight refresh, the unsigned-webhook intake and re-fetch worker, session import and matching with team and event load, paid EPTS timelines (aggregates only), and the placements read model and weekly request budget behind them.

## What it holds

- actions: 4 files
- queries: 7 files
- events: 1 file
- listeners: 2 files
- services: 3 files
- functions: 1 file
- drivers: 1 file
- access: 1 file

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `demo-purge` | action |  |  |
| `disconnectFootbar` | action | `POST /wearables/footbar/disconnect` | `member` |
| `fetchEpts` | action | `POST /wearables/epts/fetch` | `member` |
| `footbar-webhook` | action |  |  |
| `eptsTimeline` | query | `GET /wearables/epts/timeline/:wearableSessionId` | `member` |
| `eventLoad` | query | `GET /wearables/events/:eventId/load` | `member` |
| `footbarIntegration` | query | `GET /wearables/footbar-integration` | `settings.tenant.view` |
| `footbarStatus` | query | `GET /wearables/footbar/status/:athleteId` | `member` |
| `teamLoad` | query | `GET /wearables/teams/:teamId/load` | `member` |
| `wearableSession` | query | `GET /wearables/sessions/:id` | `member` |
| `wearableSessions` | query | `GET /wearables/sessions` | `member` |

The table lists the endpoints declared in this module's per-action files. An endpoint declared by a hand-written file stays at the service root (Encore names a client type by the directory that declares it): see the service's `README.md`.

## Personal data (PII)

No row of the service's `AGENTS.md` PII table is assigned to this module by its map; see that table for the service as a whole.
