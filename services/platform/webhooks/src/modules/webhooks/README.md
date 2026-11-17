<!--
Academorix file contract:
Purpose: what the webhooks module of platform/webhooks is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# webhooks

Outbound webhooks for an academy's own systems: the endpoints and their sealed signing secrets, the public v1 event catalog, fan-out from the owners' events, the signed delivery worker with retries, the delivery log with replay and its 30-day retention.

## What it holds

- actions: 5 files
- queries: 3 files
- events: 1 file
- listeners: 1 file
- services: 2 files

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `endpoint-secrets` | action |  |  |
| `purge-deliveries` | action |  |  |
| `replayDelivery` | action | `POST /webhooks/deliveries/:id/replay` | `settings.tenant.edit` |
| `sendTest` | action | `POST /webhooks/endpoints/:id/test` | `settings.tenant.edit` |
| `updateEndpoint` | action | `PATCH /webhooks/endpoints/:id` | `settings.tenant.edit` |
| `catalog` | query | `GET /webhooks/catalog` | `settings.tenant.view` |
| `listDeliveries` | query | `GET /webhooks/deliveries` | `settings.tenant.view` |
| `listEndpoints` | query | `GET /webhooks/endpoints` | `settings.tenant.view` |

The table lists the endpoints declared in this module's per-action files. An endpoint declared by a hand-written file stays at the service root (Encore names a client type by the directory that declares it): see the service's `README.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Endpoint URL, description, selected events | `webhook_endpoints` | `settings.tenant.view` holders; may identify the academy's vendor, not a person |

| Signing secret (`whsec_…`) | `webhook_endpoints.secret_blob`, AES-256-GCM sealed | shown once to the creator; never returned, logged or audited |

| Delivery payloads (public ids, amounts, counts) | `webhook_deliveries.payload` | no personal data by catalog rule; deleted after 30 days (`retention.ts`, daily cron) |

| Attempt outcome (status code, short error code, duration) | `webhook_deliveries` | never a response body |
