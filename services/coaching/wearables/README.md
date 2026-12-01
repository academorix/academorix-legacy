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

## Who gives the Footbar consent (R6, ACA-2584)

`connectFootbar` reads the athlete's age from people at connect time (`people.consentDecider`: two
booleans, never the birth date), on UTC calendar days (`services/lib/adult-consent.ts`):

- a guardian, or staff holding `wearables.connect` (owner, admin, a branch grant), records the
  "Share Footbar data" consent only while the athlete is under 18 by a readable birth date; from
  the 18th birthday, or with no readable birth date, they get `wearables_adult_decides_consent`
  ("This is now the athlete's own decision.") and no consent row is written;
- the athlete, from their own login, records it only from 18 by a readable birth date; under 18
  their login can't (`wearables_missing_permission`), even when it also holds a staff grant
  (h5), and with no readable birth date it gets `wearables_consent_age_unreadable`;
- people not answering (the age, or who the caller is) refuses with
  `wearables_consent_age_unreadable` (fails closed).

The rule is `src/modules/wearables/access/adult-consent.policy.ts`.

## Generated files

`service.declaration.ts` declares the service (name, middlewares, edge proof, database, idempotency, audit, erasure,
topics, subscriptions, nine endpoints). `node tools/scripts/gen-service.mjs coaching/wearables` turns it into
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
| client id, redirect URI, tier | code config | `footbar` in `../../lib/env-config.ts`, per environment (no process env on Encore Cloud): staging = the "Academorix Staging" app on the free Discovery plan; production client id is empty (feature reports not configured) until the production app is registered; local / test = sandbox |

Tests need none: local / test use a development keyring and a scripted fetch
(`setFootbarFetchForTests`) over `packages/academorix/footbar/src/__recorded__`.
