# @academorix/footbar

Typed client and helpers for the [Footbar](https://footbar.com) API (the Meteor leg tracker, football only).
The package holds no configuration and no secrets. It has zero network access in tests. The backend
(`integrations/footbar`, Stage 4) wires it to real storage.

| Module                         | What it does                                                                                                                                                                                                           |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `generated/footbar-api.ts`     | Types generated from `assets/spec/footbar-v1.yaml` (openapi-typescript). Regenerate: `pnpm --filter @academorix/footbar gen`. Checked in.                                                                                     |
| `schemas.ts`                   | zod schemas for every response. They tolerate the spec's looseness (`run_count`, `stop_and_go` and `acceleration` arrive as strings; numbers may be null or missing). The profile schema drops DOB, height and weight. |
| `client.ts`                    | `createFootbarClient({ fetch, getAccessToken, onRequest?, retry? })`. Paths are checked against the generated `paths`. It retries 429/503 (Retry-After), and after a 401 it retries once with a forced refresh.        |
| `pkce.ts`                      | S256 verifier and challenge (RFC 7636), `state`, constant-time state compare, `buildAuthorizeUrl`, `startAuthorization`.                                                                                               |
| `oauth.ts`                     | `exchangeCode` (the **caller** passes `clientSecret`) and `refreshTokens`.                                                                                                                                             |
| `token-manager.ts`             | Per-connection tokens with **single-flight refresh** (an in-process promise map plus an injected cross-instance lock). `invalid_grant` marks the connection `needs_reconnect`.                                         |
| `retry.ts`                     | `withRetry` and `parseRetryAfter` (delta-seconds or HTTP date).                                                                                                                                                        |
| `budget.ts`                    | Weekly request meter: Discovery allows 100 requests / week per app. It alerts once at 70 %.                                                                                                                            |
| `webhook.ts`                   | `parseWebhook(body)`. It never throws. It returns a hint plus the idempotency key `(object_id, aspect_type, event_time)`.                                                                                              |
| `lines.ts`, `epts-tracking.ts` | Line-streaming EPTS tracking parser (an async iterator over a `ReadableStream` with no buffering), plus speed bands and high acc/dec effort counts.                                                                    |
| `epts-events.ts`               | Gesture timeline summary (seconds per gesture), shots and game phases.                                                                                                                                                 |
| `epts-metadata.ts`             | Minimal EPTS metadata XML reader: session context and column schema, never player identity.                                                                                                                            |
| `units.ts`                     | Converts SI units to display units (km/h, mph, km, mi, h:mm:ss).                                                                                                                                                       |
| `mapping.ts`                   | Maps a Footbar session to `WearableMetrics` and `WearableActivity` from `@academorix/domain`.                                                                                                                          |

Tests use recorded Footbar responses (`src/core/__recorded__/recorded.ts`) and a scripted `fetch` (`src/testing/fake-fetch.ts`).
The tokens in the recordings are obviously fake placeholders. Never paste a real one.

## Decisions (2026-09-28)

- **One Academorix Footbar app** for all academies. Players are counted across tenants.
- **Scope `read_from_trackers`** (the academy fleet) comes first. Players get a Footbar push to consent the
  first time they wear an academy tracker. We only ever see academy sessions (data minimisation). The fleet
  must be registered with Footbar. A second `read` app for player-owned trackers comes later, if families ask.
- **EPTS at launch.** It is coach-triggered, per match, behind a cost confirmation. The per-session fee is
  passed through to the academy.
- **Tier:** Discovery's 100 requests / week won't cover real use, so plan for **Starter** at launch.

## OAuth design

```mermaid
sequenceDiagram
  participant App as Mobile / console
  participant API as Academorix backend
  participant FB as api.footbar.com
  App->>API: connectFootbar(athleteId, consent)
  API->>API: record consent · startAuthorization() · store {state, verifier, athleteId, user} (10 min)
  API-->>App: authorizeUrl (PKCE S256 + state)
  App->>FB: open authorizeUrl (expo-web-browser / new tab)
  FB-->>API: GET /integrations/footbar/callback?code&state
  API->>API: statesMatch · exchangeCode(clientSecret) within 60 s
  API->>API: encrypt + store tokens · fetch profile + session list
  API-->>App: 302 academorix://integrations/footbar/connected?state
  App->>API: confirmFootbarConnect(state) → status
```

- The code exchange runs **server-side**: it needs the client secret, and the auth code lives for 60 s.
  The verifier and `state` never leave the backend. The redirect URI must match the registered one
  exactly, including the trailing slash.
- **Tokens:** per-connection access and refresh tokens are encrypted at rest. They are never sent to a
  client, never logged, and never written to a fixture.
- **Refresh:** the refresh token is **single-use and rotates**. Two concurrent refreshes would burn it and
  force the player to re-consent. `createTokenManager` serialises refreshes per connection: it keeps an
  in-process promise and an injected `ConnectionLock` (a Postgres advisory lock keyed on the connection),
  and it re-reads the store inside the lock. `TokenStore.save` must be durable before it resolves.
- `invalid_grant` → `markNeedsReconnect`: the tokens are discarded, the connection moves to
  `needs_reconnect`, and the guardian or athlete is notified.

## Webhooks

- Deliveries are **unsigned**, and Footbar publishes no source IP ranges (developer guide, checked
  1 Dec 2026). The receiver's token rotation, replay window and rate limits are in
  `services/academorix/wearables/README.md` (Webhook authentication). Treat the body as a **hint only**:
  1. The callback URL carries an unguessable path token, which is itself a secret.
  2. Ack `200` within 2 s and enqueue.
  3. A worker **re-fetches** the session through the API with the stored token.
- Footbar retries up to 3×, so processing is idempotent on `(object_id, aspect_type, event_time)`
  (`webhookIdempotencyKey`).
- `updates.authorized = "false"` → revoke the connection and purge its tokens.
- The budget is webhook-driven: no polling, and one `session/detail` call per new session. `onRequest`
  feeds the weekly meter.

## EPTS

- **Billing:** per session. One tracking call plus one events call on the same session count as one
  unit, and a second call bills again. Metadata is free.
- **Not ready yet:** `503` + `Retry-After` means the timeline is being computed. `withRetry` polls
  (you're only billed for `200`). A `503` without `Retry-After` is transient, and we back off
  exponentially.
- **Storage:** tracking is up to ~150 MB, so stream it with `aggregateTracking(stream)` and
  `summarizeEptsEvents(stream)`. Store **aggregates only**, never the raw stream.
- **Row format:** the docs show `:`-separated tracking rows while timestamps are ISO 8601. The parsers
  accept `:`, `,`, `;` and tab. **Verify against the first real recorded response** and pin it with a
  fixture.

## Secrets

| Name                        | Kind                                                               | Set by                |
| --------------------------- | ------------------------------------------------------------------ | --------------------- |
| `FootbarClientId`           | config (not secret, but kept with the app config)                  | a human               |
| `FootbarClientSecret`       | application secret: `secret("FootbarClientSecret")` in the backend | a human, in the vault |
| `FootbarWebhookPathToken`   | application secret: the unguessable webhook path segment           | a human               |
| `FootbarTokenEncryptionKey` | application secret: keyring for tokens at rest (backend)           | a human, in the vault |

Footbar shows the client secret **once**. Store it straight into the vault, never in chat, a file, a test
or a log. This package only ever receives it as the `clientSecret` argument to `exchangeCode` or
`refreshTokens`.

## Stage-4 (backend `services/academorix/wearables`, built 2026-09-29)

- [x] `GET /integrations/footbar/callback`: check `state`, `exchangeCode`, store the tokens encrypted, then
      redirect to `academorix://integrations/footbar/connected`.
- [x] Encrypted token store (`TokenStore`) plus an advisory-lock `ConnectionLock`.
- [x] `POST /integrations/footbar/webhook?token=…` (raw endpoint; the token in the query, never the path, trace leak f2): ack, dedupe on the idempotency key,
      enqueue.
- [x] Re-fetch worker (suggestions are computed by development from `wearable-session-imported`): `session/detail` → `toWearableMetrics` → `matchWearableSession` → suggestions.
- [x] EPTS job: quote → confirmation token → stream tracking and events → aggregates. Record the fee
      against the academy.
- [x] Budget counter table, 70 % alert to platform ops, and 429 backoff.
- [x] Disconnect: delete tokens, stop sync, and apply the academy's retention choice to imported stats.
