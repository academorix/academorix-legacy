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
| age can't be read       | nobody (people unreachable, an athlete people does not know, or no readable date of birth; fails closed) | `wearables_consent_giver_unknown`  |

Staff and coaches never record it. Who the caller is comes from people's `relationships` feed, the
age from people's `consentDecider` (two booleans on UTC calendar days, the shared rule in
`services/platform/service-kit/adult-consent.ts`; the birth date never leaves people); neither is
taken from the request. Disconnecting withdraws the consent: whoever holds `wearables.connect` may,
and with the flag on the adult athlete themself too, while a guardian of an adult athlete may not.
The connection view's `canConnect` / `blockedReason` give the same answer. When the flag is on for
good, delete it and the `fromEighteen` branches.

### With the flag off: main hotfix #4 (R6, ACA-2584)

With the flag off (production), or a flag store that can't be read, the rule of main's hotfix #4
still holds (development twin of main 2a494e4a73, 476fdba620 and 66d5600053): no consent row is
written for a refused connect.

| Caller                                                   | Records it                                         | Otherwise refused with             |
| -------------------------------------------------------- | -------------------------------------------------- | ---------------------------------- |
| the athlete, from their own login (`wearables.view`)    | from 18 only                                       | `wearables_guardian_decides`       |
| a guardian (`own-children` grant of `wearables.connect`) | under 18 only                                      | `wearables_adult_athlete_decides`  |
| staff holding `wearables.connect` unconditionally        | under 18 only (CTO ruling, main h4)                | `wearables_adult_athlete_decides`  |
| anyone, age can't be read                                | nobody (no readable birth date, or people down)   | `wearables_consent_age_unreadable` |
| anyone, relationships unreadable                         | nobody (the athlete can't be told from staff)      | `wearables_consent_age_unreadable` |

The athlete's own login records it only as the athlete, from 18, whatever staff grant it holds (main
h5); so does one that `relationships` no longer shows as the athlete (hotfix #6).

## Webhook authentication

Footbar does **not** sign its webhook deliveries and publishes **no** source IP ranges (its developer
guide, `GET https://developers.footbar.com/schema/`, section "Using webhooks", checked 1 Dec 2026; the
copy in `packages/academorix/footbar/assets/spec/footbar-v1.yaml` says the same). So there is no signature to
verify and no allow-list to apply; the intake (`src/modules/wearables/actions/footbar-webhook.action.ts`,
checks in `src/modules/wearables/functions/webhook-auth.function.ts`) relies on the path token, and with
the platform flag `wearables.webhookAuthV2` (ACA-2952, HIGH; global only; on in development and staging,
OFF in production until it is verified there) also on:

| Check            | With the flag on                                                                                     | Answer                     |
| ---------------- | ---------------------------------------------------------------------------------------------------- | -------------------------- |
| Path token       | `FootbarWebhookPathToken` is one value or a rotation pair `<new>,<old>`; both compared (hashed, constant time); under 32 characters counts as unset | wrong / unset: `404`        |
| Rate limit       | per client network: 300 requests a minute (sliding); 10 wrong tokens in 10 minutes                  | `429` + `Retry-After`      |
| Replay window    | `event_time` older than 24 h, more than 5 min ahead, or unreadable: dropped                         | `200` (Footbar won't retry) |
| Dedupe           | `(object_id, aspect_type, event_time)` in `webhook_deliveries`; keys kept 8 days (longer than the window) | replay: `200`, not queued |

The body stays a hint: the worker re-fetches the session through the API with the stored token. Logs
carry outcomes only (`queued`, `duplicate`, `stale`, `not_found`, `rate_limited`, top-level field names
of a bad body), never the token, the body or a value from it. With the flag off the intake is as
before: one token compared whole, no window, no limit. A flag store that can't be read keeps the last
answer (off when there is none).

**Stale deliveries are reconciled** (ACA-2983; `functions/webhook-reconcile.function.ts`,
`actions/webhook-reconcile.action.ts`, cron `wearables-webhook-reconcile`, daily at 03:40 UTC). A delivery outside
the replay window is still acked and dropped, but the intake now counts it on the Footbar user's
`footbar_users` rows (`stale_events`, `stale_since`: counts and times only). Once a day the reconcile reads the
newest sessions of those users (one list call each) and imports any session from the last 14 days that the
link does not hold (`importSession`, the same upsert key as a webhook import), then clears the count it read.
Footbar's Discovery tier allows 100 database requests a week for every academy together, so it never polls a
healthy link, handles at most 10 links and 5 sessions per link a run, and stops while 25 weekly requests stay
free for webhook re-fetches. A link it could not finish keeps its count and is tried again the next day; a link
without the family's consent, or no longer connected, is only cleared. It needs no flag and no new secret: with
the flag off nothing is counted, so nothing is polled. It does not repair a missed `update` or `destroy` of a
session we already hold. The run logs one `footbar reconcile` line of counts; a rising `failed` or `partial`
count is the signal to look.

**Rotate the path token** (flag on; a human sets every value, generate with `openssl rand -hex 32`, never
base64: a `/` or `+` breaks the URL):

1. Set `FootbarWebhookPathToken` to `<new>,<old>` (Infisical `/services/backend`, then sync to Encore).
2. In the Footbar developer portal, change the app's webhook callback to
   `{API}/integrations/footbar/webhook?token=<new>` (trace leak f2: the token rides the QUERY of the
   sensitive raw endpoint, which Encore never records; the old path form
   `{API}/integrations/footbar/webhook/<token>` keeps taking deliveries until 2026-12-15 only, so a person
   re-registers the callback in this query form before then).
3. Watch the log line "footbar webhook on the previous path token": once it stops (and at least 24 h,
   the replay window, after step 2), set `FootbarWebhookPathToken` to `<new>` alone.

With the flag off a pair is compared whole and every delivery is refused, so never set a pair while
the flag is off in that environment.

**A revoke claim is checked with Footbar** (flag on, ACA-2981; `functions/revoke-check.function.ts`).
A delivery saying `authorized: "false"` is a claim only: anyone holding the path token could send it.
The worker makes one read-only call with the connection's stored token (`GET /v1/session/list/`, same
token store and advisory lock as every refresh) and then:

| Footbar answers                                   | The connection                                                                                       |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 401 to the GET (after one refresh) or `invalid_grant` | revoked and its tokens purged, as before (kept if it was reconnected after the check began)          |
| 2xx                                               | kept; "revoke claim refused" logged (ids only) and counted as a path-token miss on the sender's network; new claims within 10 min refused without a probe |
| timeout, network error, 5xx, 429, 403, budget spent, a token endpoint error with no OAuth `error` | kept, marked `revoke_check` pending; the delivery is retried on the worker's retry policy (30 s doubling, capped at 10 min); after 5 probes the check gives up and nothing is purged |

One check runs per connection at a time (a compare-and-set on `connections.revoke_check`). The GET
times out after 10 s; a refresh the probe starts is never aborted (an aborted refresh Footbar already
rotated would lose the one-time refresh token and turn the next probe into a false `invalid_grant`). With
the flag off the claim purges on its word, as before.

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
| `FootbarWebhookPathToken`                   | secret     | the unguessable webhook path segment (deliveries are unsigned); `<new>,<old>` while rotating (flag `wearables.webhookAuthV2` on) |
| client id, redirect URI, tier | code config | `footbar` in `../../platform/service-kit/env-config.ts`, per environment (no process env on Encore Cloud): staging = the "Academorix Staging" app on the free Discovery plan; production client id is empty (feature reports not configured) until the production app is registered; local / test = sandbox |

Tests need none: local / test use a development keyring and a scripted fetch
(`setFootbarFetchForTests`) over `packages/academorix/footbar/src/core/__recorded__`.
