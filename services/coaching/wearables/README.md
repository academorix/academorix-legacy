# wearables — Footbar

The Footbar integration (`@academorix/footbar` holds the protocol; this service holds the wiring).

| Area                                                                                                  | Where                     |
| ----------------------------------------------------------------------------------------------------- | ------------------------- |
| Connect: consent, PKCE + state (hashed, verifier sealed, 10 min), https callback, confirm, disconnect | `connect.ts`              |
| Tokens at rest (AES-256-GCM, key id per row), single-flight refresh (advisory lock), request meter    | `footbar.ts`              |
| Unsigned webhook: path token → dedupe `(object_id, aspect_type, event_time)` → queue → re-fetch       | `webhook.ts`              |
| Import, matching to scheduled sessions, reads, team / event load                                      | `sessions.ts`             |
| EPTS: quote → confirmation token → job (aggregates only) → cost event                                 | `epts.ts`, `epts-view.ts` |
| Placements read model (`enrollment-changed`, `scope-changed`)                                         | `readmodel.ts`            |
| Settings overview (counts, weekly budget, webhook health)                                             | `integration.ts`          |

Events published: `wearable-connection-changed`, `wearable-session-imported` (development computes
suggestions), `wearable-cost-incurred` (money posts the pass-through fee). Internal queues:
`footbar-webhook-received`, `epts-job-requested`.

## Secrets and config (names only; a human sets every value)

| Name                                        | Kind       | Purpose                                                        |
| ------------------------------------------- | ---------- | -------------------------------------------------------------- |
| `FootbarClientSecret`                       | secret     | server-side code exchange + refresh                            |
| `FootbarTokenEncryptionKey`                 | secret     | keyring `<kid>:<base64 32 bytes>[,…]`; the first key encrypts  |
| `FootbarWebhookPathToken`                   | secret     | the unguessable webhook path segment (deliveries are unsigned) |
| client id, redirect URI, tier | code config | `footbar` in `../../lib/env-config.ts`, per environment (no process env on Encore Cloud): staging = the "Academorix Staging" app on the free Discovery plan; production client id is empty (feature reports not configured) until the production app is registered; local / test = sandbox |

Tests need none: local / test use a development keyring and a scripted fetch
(`fakeFootbarProvider()` in `fake-footbar.ts`, over `setFootbarFetchForTests`) over
`packages/academorix/footbar/src/__recorded__` (`recorded-footbar.ts`). A PR preview answers with the
same recordings and fixed public test values (`docs/plans/provider-fakes.md`, ADR 0028).
