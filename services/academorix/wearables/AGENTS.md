# wearables — agent notes

- Tokens never leave `footbar.ts` / `connect.ts`: never returned, logged, put in an event or a fixture.
  Real tokens never go into tests; the recordings use obviously fake placeholders.
- Every refresh goes through `tokenManager(tenant)`. It adds an advisory lock around the per-process
  single flight, because refresh tokens are single-use. Never call `refreshTokens` directly.
- Webhook bodies are hints. Always re-fetch through the API. Never trust a body's metrics.
- A stale webhook delivery (outside the replay window) is dropped but counted on `footbar_users`
  (`stale_events`); the daily `wearables-webhook-reconcile` cron imports what it missed, budget-aware
  (Discovery: 100 requests a week for all academies; keep the reserve) and consent-gated (ACA-2983).
- First-use family consent (owner decision 27 Nov 2026, `src/modules/wearables/services/family-consent.service.ts`): nothing processes a
  child's data before their family has given it (`safety.familyConsents`, asked on every connect,
  first sync, webhook import, paid EPTS fetch, EPTS job run and read). Connect, EPTS fetch and the
  one-athlete reads (`wearableSessions?athleteId`, `wearableSession`, `eptsTimeline`) answer
  `wearables_family_consent_required` (after the access check, so another family's child stays
  not_found); team / event reads (`wearableSessions?teamId`, `teamLoad`, `eventLoad`) leave the
  child out; imports skip the child (webhook outcome `skipped_family_consent`; one delivery
  reaches every academy holding the Footbar user, each academy is asked for its own child before
  any import, and the delivery reads `skipped_family_consent` when any academy skipped,
  `src/modules/wearables/functions/webhook-fanout.function.ts`); a job confirmed
  before a withdrawal is skipped before any paid call (`epts_request.skipped`, ids only). A
  `data_processing` withdrawal (`consent-changed`, subscription `wearables-family-consent`,
  `src/modules/wearables/listeners/family-withdrawal.listener.ts`) pauses the child's live Footbar links through `purgeConnection`: tokens
  deleted, the Footbar user mapping removed, the connector told; imported data stays under the
  retention choice. Tests set the answer with `setWorldFamilyConsent` (`src/contracts/testing/test-world.ts`); a world's
  athlete starts with it given. `src/__tests__/family-consent-safety.test.ts` is the one suite that calls safety.
- EPTS: store aggregates only. Never repeat a billed tracking call (the aggregate is kept while events
  are pending). Publish the cost once (`cost_recorded_at` latch).
- Display names in views (athlete, connected-by, consent-by, academy, matched session title) are
  resolved at read time from people / identity / tenancy / scheduling (`names.ts`) and never stored.
  `identity.contacts` also answers an e-mail address: read the name only.
- Tenant-owned tables: RLS + `withTenant`. The global tables (`oauth_states`, `footbar_users`,
  `webhook_deliveries`, `request_budget`) carry no PII and are read with plain SQL.

## Generated files

- The service is declared in `service.declaration.ts` (literals only; the generator reads it, never runs it).
  `pnpm academorix gen service academorix/wearables` writes `encore.service.ts` (middlewares and the
  edge-proof block, which names `EdgeWorkerSharedSecret` and never a value), `db.ts`, `orm.ts`, `cache.ts`
  (the idempotency keyspace), `audit-publish.ts`, `support-recorder.ts`, `erasure.ts`, `subscriptions.ts` and `api.ts`;
  `--check` exits 1 when one is stale, missing or edited by hand. **Never edit those nine files**: change the
  declaration and run the command.
- Generated endpoints: the reads `footbarStatus`, `wearableSessions`, `wearableSession`, `teamLoad`, `eventLoad`,
  `eptsTimeline`, `footbarIntegration` and the writes `fetchEpts`, `disconnectFootbar`. Their handlers are plain
  functions in `connect.ts`, `sessions.ts`, `epts.ts` and `integration.ts`; the wire types stay where they were.
  The athlete rule (`requireForAthlete` / `allowedForTeam`) is read from the placement rows INSIDE the transaction,
  so it stays in the handler. A read's `finish` runs after the transaction and resolves the names (people,
  identity, tenancy, scheduling); a write's `afterCommit` publishes (and, for a disconnect, deletes the global
  `footbar_users` row) between the commit and the audit line, exactly as before. Pinned by `order.test.ts`.
- The generated subscriptions (`subscriptions.ts`) keep their names, topics and retry policies; the handlers are
  `applyEnrollment`, `rewriteScopePaths` (`readmodel.ts`), `handleEptsJob` (`epts.ts`) and `handleWebhookDelivery`
  (`webhook.ts`). `events.ts` (the five topics) and `limits.ts` (`publicLimits`, the callback's rate counters) are by hand.
- Written by hand and listed under `handWritten`: `connectFootbar` (PKCE verifier and keyring seal between two
  transactions), `confirmFootbarConnect` and `quoteEpts` (POSTs with no key and no audit), the public raw endpoints
  `footbarCallback` and `footbarWebhook`, and the five internal demo / purge endpoints. Tokens, verifiers and
  webhook bodies stay in `footbar.ts`, `connect.ts`, `webhook.ts` and `config.ts`; none of that is generated.

## PII

| Data                          | Table                                           | Class                 | Notes                                                                                                       |
| ----------------------------- | ----------------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------- |
| OAuth access / refresh tokens | `connections.token_blob`                        | secret                | AES-256-GCM, AAD = connection id; key id in `token_key_id`; purged on disconnect / revoke / `invalid_grant` |
| PKCE verifier                 | `oauth_states.verifier_blob`                    | secret                | sealed; `state` stored as SHA-256 only; 10-minute TTL                                                       |
| Footbar user id               | `connections.external_user_id`, `footbar_users` | internal              | not PII on its own; the profile (name, DOB, height, weight) is never stored                                 |
| Session metrics + title       | `wearable_sessions`                             | pii (health-adjacent) | an athlete's performance data; the retention choice applies on disconnect                                   |
| EPTS aggregates               | `epts_requests.summary`                         | pii (health-adjacent) | the raw tracking stream is never stored                                                                     |
| Consent                       | `data_consents`                                 | internal              | who granted it, when, and the wording version shown (`text_version`)                                        |
| Assistant facts (ACA-1514)    | read of `wearable_sessions` (`assistant-facts.ts`) | pii (health-adjacent) | internal `POST /internal/wearables/assistant-facts`, as the caller (`wearables.view` readers); refused unless the module is on, the Footbar consent stands and the athlete has AI consent; stored aggregates only (date, activity, duration, distance, sprints, top speed, shots, 5-min splits); never a name, profile field or EPTS |
