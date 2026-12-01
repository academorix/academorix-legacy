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

## Who gives the Footbar consent

The "Share Footbar data with <academy>" consent is recorded by `connectFootbar`. The from-18 rule
(ACA-2674) sits behind the platform flag `wearables.footbarConsentFromEighteen` (global only; on in
development and staging, OFF in production until its staging run) and lives in
`src/modules/wearables/access/consent-giver.policy.ts`:

| Athlete                 | Who records it                                        | Everyone else is refused with      |
| ----------------------- | ----------------------------------------------------- | ---------------------------------- |
| 18 or over              | the athlete, from their own login                     | `wearables_adult_athlete_decides`  |
| under 18                | a guardian of the athlete (`wearables.connect`)       | `wearables_guardian_decides`       |
| age can't be read       | nobody (people unreachable; fails closed)             | `wearables_consent_giver_unknown`  |

Staff and coaches never record it. Who the caller is comes from people's `relationships` feed, the
age from people's `anyAthleteUnder18` (an unknown athlete or unreadable date of birth counts as under
18); neither is taken from the request. Disconnecting withdraws the consent: whoever holds
`wearables.connect` may, and with the flag on the adult athlete themself too, while a guardian of an
adult athlete may not. The connection view's `canConnect` / `blockedReason` give the same answer.
With the flag off, or a flag store that can't be read, whoever holds `wearables.connect` records it,
as before. When the flag is on for good, delete it and the `fromEighteen` branches.

## Generated files

`service.declaration.ts` declares the service (name, middlewares, edge proof, database, idempotency, audit, erasure,
topics, subscriptions, nine endpoints). `pnpm academorix gen service academorix/wearables` turns it into
`encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`, `audit-publish.ts`, `support-recorder.ts`, `erasure.ts`,
`subscriptions.ts` and `api.ts`; add `--check` to verify them (exit 1 if one is stale, missing or edited by hand).
These nine files are generated: edit the declaration, never them. The handlers are in `connect.ts`, `sessions.ts`,
`epts.ts` and `integration.ts`; the connect start, the confirm, the quote, the raw callback and webhook and the demo /
purge endpoints are written by hand. The secrets (`config.ts`) are never generated.

## Secrets and config (names only; a human sets every value)

| Name                                        | Kind       | Purpose                                                        |
| ------------------------------------------- | ---------- | -------------------------------------------------------------- |
| `FootbarClientSecret`                       | secret     | server-side code exchange + refresh                            |
| `FootbarTokenEncryptionKey`                 | secret     | keyring `<kid>:<base64 32 bytes>[,…]`; the first key encrypts  |
| `FootbarWebhookPathToken`                   | secret     | the unguessable webhook path segment (deliveries are unsigned) |
| client id, redirect URI, tier | code config | `footbar` in `../../platform/service-kit/env-config.ts`, per environment (no process env on Encore Cloud): staging = the "Academorix Staging" app on the free Discovery plan; production client id is empty (feature reports not configured) until the production app is registered; local / test = sandbox |

Tests need none: local / test use a development keyring and a scripted fetch
(`setFootbarFetchForTests`) over `packages/academorix/footbar/src/core/__recorded__`.
