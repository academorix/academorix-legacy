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
| `FOOTBAR_CLIENT_ID`, `FOOTBAR_REDIRECT_URI` | env config | the app's client id; the registered https callback, exact      |
| `FOOTBAR_TIER`, `FOOTBAR_BASE_URL`          | env config | `starter` by default; sandbox override                         |

Tests need none: local / test use a development keyring and a scripted fetch
(`setFootbarFetchForTests`) over `packages/footbar/src/__recorded__`.
