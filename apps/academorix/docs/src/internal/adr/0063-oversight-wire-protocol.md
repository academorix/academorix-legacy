# 0063 — The Oversight wire protocol: the platform's error shape, one catalogue, revisions and a CSRF header

- Status: Proposed
- Date: 2026-11-16
- Deciders: owner (Oversight is a product on the platform, not a separate stack); Claude (design)
- Builds on: `services/lib/errors.ts` (`coded.*`, `withCode`), `services/lib/idempotency.ts`,
  `services/lib/step-up.ts`
- Related: ADR 0056 and 0057 (the realm session and the authority principal, branch
  `claude/signin-realms-48f164`: the cookie, the realm host, no JWT), ADR 0060, ADR 0062 (route table), ADR 0065
- Detail: `apps/academorix/docs/src/internal/specs/oversight-api.md` section 7, `apps/academorix/docs/src/internal/specs/oversight-error-codes.md`

## Context

Oversight's first wire draft answered failures with its own envelope, `{ "error": { code, message, reason,
details, requestId } }`. An Encore `api()` cannot emit that without a raw endpoint, and
`services/lib/error-codes-coverage.test.ts` fails any 4xx whose code is not in `ERROR_CODES`. The platform
answers Encore's error JSON with a stable code in `details.fields` (`ERROR_CODE_FIELD`). The conformance audit
of 16 Nov asked Oversight to pick one.

## Decision

1. **The platform's error, not our own.** A failure is Encore's JSON `{ code, message, details }`;
   `details.fields` lists field errors and ends with `{ "field": "code", "message": <stable code> }`;
   `details.requestId` repeats `X-Request-Id`. The body's `code` decides the family (eight: `unauthenticated`,
   `permission_denied`, `not_found`, `invalid_argument`, `failed_precondition`, `aborted`,
   `resource_exhausted`, `unavailable`); statuses are Encore's (`failed_precondition` and `invalid_argument` are
   400, `aborted` 409, never 412). `errorToWire` and `apiErrorFromWire` (`src/core/errors.ts`) are the two
   directions; the mock server and `services/oversight` answer through `errorToWire`.
2. **A reason is a catalogue code.** The word a screen translates (`same_approver`) travels as a code:
   `OVERSIGHT_REASON_CODES` (`src/core/reason-codes.ts`) maps it to the platform's code where one has the
   meaning, else to the proposed `oversight_<reason>`. `apps/academorix/docs/src/internal/specs/oversight-error-codes.md` lists 206 proposed
   codes (plus three family defaults: `oversight_not_found`, `oversight_precondition_failed`,
   `oversight_conflict`) for a new `error-codes-oversight.ts` in `@academorix/domain`; `core.reason-codes.test.ts`
   keeps the file and the table equal. A client keeps a code it does not know and shows the server's message.
3. **Step-up.** `reauth_required` is the platform's `step_up_required` (`permission_denied`, 403, the
   10-minute window of `services/lib/step-up.ts`), with the purpose in `details.fields`. Not
   `operator_step_up_required`, which is Ops'. A step-up takes a second-factor code only
   (`POST /identity/me/step-up { code }`).
   The sign-in session confirmed the codes (the platform's `ERROR_CODE_FIELD`, `"code"`): `step_up_required`
   (`permission_denied`), `realm_second_factor_required` (`failed_precondition`: the authority requires a second
   factor and the session has none yet; only personal endpoints answer until a step-up, reason
   `second_factor_required`), `principal_not_allowed` (`not_found`: an authority session on a non-authority
   endpoint) and `authority_principal_required` (`not_found`: a non-official on an Oversight endpoint). The last
   two are non-leaking `not_found`s.
4. **Request id.** The client sends `X-Request-Id` (a UUID) on every call; the server echoes it and makes one
   when absent. `Accept-Language` carries the screen's language.
5. **`Idempotency-Key`** on every write, made per user intent (`useIntentKey`). The server keeps a completed
   (2xx) answer 24 hours under (official, method, key) and replays it with `Idempotency-Replayed: true`; a
   failed write does not consume the key; the same key while running is `failed_precondition`
   `request_in_progress` with `Retry-After: 1`; the same key with another body is `idempotency_key_reused`; none
   at all is the platform's `idempotency_key_required`. The platform helper keys by tenant; an authority has
   none, so the keyspace is `idem/:authority/:op/:key`, the actor hashed in as today.
6. **`If-Match` revisions.** An editable record carries an opaque `revision`; its write sends it back (body
   and `If-Match`); a stale one is `aborted`, 409, reason `stale_revision`: reload and decide again.
7. **`X-Oversight-Request: 1`** on every call that is not a `GET`, with the host-only, `SameSite=Lax` realm
   cookie (ADR 0056); a write without it, or from another `Origin`, is `permission_denied`, reason `csrf`. No
   request carries a token, authority id or role. The sign-in conversation is not part of this wire: it is the
   identity provider's, on `auth.`; the client only redirects there (`buildSignInRedirect`, PKCE) and the
   route table marks those calls `providerSide`.
8. **Cursor paging.** `?limit=` (1 to 100, default 25) and `?cursor=`; the answer is `{ items, nextCursor?,
   total }`; the cursor is an opaque keyset, never read or built by a client; a foreign cursor is `invalid_argument`.
9. **`202`.** A governed write may answer `202` with a `PendingApprovalAnswer` (ADR 0065); an asynchronous call
   (exports, Assistant runs, provisioning, boundary import) answers `202` with a job to poll. A governed route
   answering `202` with anything else is refused by the client.
10. **Retry-After and rate limits.** `429` and `503` carry `Retry-After` (and `details.retryAfter`); limited
    classes carry `RateLimit-Limit`, `-Remaining`, `-Reset`. Sign-in calls: 10 a minute per address.
11. **ETag on polling.** `getExport` answers an `ETag` and `retryAfterSeconds`; the client sends
    `If-None-Match` and a `304` answers the kept job.
12. **Cancellation and retries.** Every call takes `signal`; an aborted call is `CancelledError`, not an
    `ApiError`, never retried or shown. One owner per failure: the transport retries a `GET` once (at most
    twice) on 502, 503, 504, network failure and timeout, never a write; its errors are marked `retryHandled`
    so react-query does not retry them again.

## Consequences

- Any platform client reads an Oversight error; one request id traces a call across the proxy and the service.
- The 206 codes must be registered before `services/oversight` throws them; the catalogue already holds about
  two thousand. Copy for `error.code.*` stays optional while only Oversight's screens show them.
- **No cross-origin credentials.** The browser reaches every endpoint (Oversight's and the sign-in session's) through the
  same-origin `/api` proxy Worker of the authority's host (ADR 0014 section 4); the session is the host-only `__Host-`
  cookie on that host and the Worker forwards it to `api.academorix.com`. A per-authority origin can never be in a
  CORS allow-list, so `global_cors` needs no Oversight origin and the adapter's default `baseUrl` `/api` is right.
  The Worker is rows 21.4 and 21.11 (build lane). The official's own sessions are Better Auth's routes under `/auth`
  (identity), and any request touches the realm's idle timer at most once a minute, so there is no keep-alive call.
- The lib `idempotent()` and `ApiError` helpers need an authority-keyed variant; this is part of the service.

## Alternatives considered

- **Keep the `{ error: ... }` envelope and adapt at the gateway.** Rejected: a second shape for clients, a
  gateway to run, and no gain.
- **Answer `412` for a stale revision.** Rejected: Encore cannot; clients still read a bare `412` as
  `failed_precondition`.
- **A bearer token and no CSRF header.** Rejected: ADR 0056 binds the session to a realm host cookie and never
  mints a JWT.
- **One code per family, reasons only in text.** Rejected: screens translate by reason; stable codes are what
  the platform's tests and clients expect.

## Revival trigger

The catalogue owner objects to 206 codes in one block; Encore adds first-class `412` or response headers.

## Open questions

1. Register all 206 codes, or merge near-duplicates first (build lane)?
2. **Resolved (16 Nov, A2):** `AuthMethod` is `sso | passkey` and spec 7.8.2 says an e-mailed code only enrols
   or recovers a passkey (the `passkey_enrolled` step; no session). How an outside reviewer without a directory
   gets their first passkey is the sign-in session's page on `auth.`; the owner still decides who may be one.
