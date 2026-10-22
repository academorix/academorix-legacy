# identity

Better Auth (authentication only), persons, academy memberships and the app's single
`authHandler`. The Better Auth plan (plugins, secret names, session fields) is typed in
`@academorix/identity/server`; `better-auth.ts` is its runtime. The `organization` plugin is
deliberately absent: tenancy, IAM and audit are ours.

| Endpoint             | Method | Path                                | Auth     | Notes                                                                                                                                                                                                                                |
| -------------------- | ------ | ----------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `betterAuth`         | *      | `/auth/*path`                       | none     | Better Auth: email + password, magic link, passkey, 2FA, bearer, JWT + `/auth/jwks`                                                                                                                                                  |
| `lookup`             | POST   | `/identity/lookup`                  | none     | identifier-first; same shape for every address; rate-limited                                                                                                                                                                         |
| `switchTenant`       | POST   | `/identity/switch-tenant`           | yes      | sets `session.activeTenantId` after a membership check; not_found otherwise; `Idempotency-Key`                                                                                                                                       |
| `myMemberships`      | GET    | `/internal/identity/my-memberships` | internal |                                                                                                                                                                                                                                      |
| `addMembership`      | POST   | `/internal/identity/memberships`    | internal | idempotent                                                                                                                                                                                                                           |
| `createUser`         | POST   | `/internal/identity/users`          | internal | verified user + person (seed, invites)                                                                                                                                                                                               |
| `me`                 | GET    | `/identity/me`                      | yes      | the apps' `me()`; a `head_coach` grant opens the coach console                                                                                                                                                                       |
| `registerAccount`    | POST   | `/signup/account`                   | none     | self-serve sign-up (`?plan=free`): Better Auth account + verification email, or a magic link when `password` is null; same answer for every address (an existing one gets an "account exists" email); 20 / h per IP, 5 / h per email |
| `resendVerification` | POST   | `/signup/resend`                    | none     | a new verification link; same answer for every address; shares the sign-up limits                                                                                                                                                    |
| `signupOutbox`       | GET    | `/dev/signup-outbox`                | none     | **local / test only** (`devSignInAllowed`): the last link emailed to an address (no Resend locally); `not_found` elsewhere                                                                                                           |
| `accountStatus`      | POST   | `/internal/identity/account-status` | internal | the caller's verified flag + person (created on first use) for tenancy's `createAcademy`                                                                                                                                             |
| `mySecurity`         | GET    | `/identity/me/security`             | yes      | spec 044 (L.37): the caller's passkeys, two-step (TOTP), backup codes left, and the active academy's requirement (`none` / `recommended` / `required` + `graceEndsAt`, `enrolmentDue`) from settings `security.factor.requireFor` / `.graceDays`; stamps `memberships.factor_grace_started_at` the first time the policy covers the member, clears it when it stops |
| `nativePasskeyOptions` | POST | `/identity/me/passkeys/native/options` | yes (bearer session token) | the app's passkey creation options (Better Auth `generatePasskeyRegistrationOptions` run server-side); the challenge cookie comes back as an opaque `challenge` (docs/adr/0005) |
| `nativePasskeyVerify` | POST  | `/identity/me/passkeys/native/verify` | yes (bearer session token) | stores the platform-created passkey; the WebAuthn origin must be one of `envConfig().passkeyNativeOrigins` (iOS `https://<rp id>`, Android `android:apk-key-hash:…` once `ANDROID_SIGNING_CERT_SHA256` is set), else `failed_precondition`; `Idempotency-Key` |
| `passwordPolicy`     | POST   | `/identity/password/policy`        | none     | spec 044: the effective password rule (`minLength`, `maxLength`, `breachCheck`) — the platform's, or a reset token's account's strictest academy rule; sensitive                                                                                                  |
| `breachRecheck`      | POST   | `/internal/identity/breach-recheck` | internal | hourly cron `identity-breach-recheck` (`jobs.ts`): re-asks the range API for passwords accepted while it was down; emails `password_breached`                                                                                                 |
| `uaePassStatus`      | GET    | `/identity/uae-pass`                | none     | backlog 16.3 (ADR 0030): `{ enabled, providerId: "uaepass", staging }` — whether the sign-in screen may offer UAE PASS (both `UaePass*` client secrets set) |
| `myUaePass`          | GET    | `/identity/me/uae-pass`             | yes      | the caller's own UAE PASS-verified attributes (EN / AR names, nationality, gender, verified email / mobile, user type, `idVerified`) or `null`; the Emirates ID only as `•••• 1234` |
| `devSignIn`          | POST   | `/dev/sign-in`                      | none     | **local only** (`devSignInAllowed`: local cloud + development / test): a session for a seeded email, for `smoke:http`; `not_found` elsewhere                                                                                         |
| `ensureDemoAccount`  | POST   | `/internal/identity/demo/accounts`  | internal | demo-world sign-in accounts only (`DEMO_ACCOUNTS`), where the seed policy allows demo data (never production): creates the verified account and sets its email + password credential — a local password from `/dev/seed`, or the secret `DemoAccountPassword` (staging). Nothing is mailed; the password is never logged or returned |

**authHandler** (`auth.ts`): session cookie → Better Auth session; `Authorization: Bearer`
→ a JWT (verified against the `jwks` public keys, cached 5 min) or a bearer session token.
The tenant is the session's `activeTenantId` (or the JWT claim), re-checked against an
active membership; grants come from `iam.resolve`. `X-Scope-Path` is kept only when it sits
inside a granted path.

Secrets (names only): `BetterAuthSecret` (required outside local/test), `GoogleClientSecret`,
`AppleClientSecret`, `MicrosoftClientSecret` (optional; a provider is enabled only when its
secret and its `*_CLIENT_ID` are set), `TwilioAccountSid`, `TwilioAuthToken`,
`TwilioVerifyServiceSid` (phone sign-in is off unless all three are set), `UaePassClientId`,
`UaePassClientSecret` (UAE PASS is off unless both are set), `UaePassIdnEncryptionKey`,
`UaePassIdnHashKey` (seal and hash the Emirates ID; required outside local/test once UAE PASS is on).

**UAE PASS** (backlog 16.3, ADR 0030; `uae-pass*.ts`): a Better Auth generic-OAuth provider
(`uaepass`) — `POST /auth/sign-in/social`, `POST /auth/link-social`, `GET /auth/callback/uaepass`
(the one registered redirect URI, `<apiBaseUrl>/auth/callback/uaepass`), `POST /auth/unlink-account`,
and `POST /auth/sign-out`, which answers the UAE PASS logout URL for a linked user. Back-channel
token call with HTTP Basic; staging IdP everywhere but production. The `validateUserInfo` gate:
any user type may sign in to an existing link (SOP1 = login only); linking needs the signed-in
user's request and SOP2 / SOP3, never an implicit same-email merge; sign-up only with
`requestSignUp` and SOP2 / SOP3; one Emirates ID per account. Verified attributes go to
`uae_pass_identities` after the link is written; no UAE PASS token is kept.

**Sign-up emails** (`mailer.ts`): Better Auth's verification (24 h, `autoSignInAfterVerification`)
and magic-link (15 min) emails go through notifications' internal `sendTransactionalEmail` (Resend,
`ResendApiKey` — declared in notifications; without it the email is skipped and logged redacted).
Locally and in `encore test` the link is also kept in an in-memory dev outbox read by
`GET /dev/signup-outbox`. Links are credentials: never logged. The email's `callbackURL` must be
on a trusted origin (`https://console.academorix.com`, `https://staging.console.academorix.com`, `https://*.academorix.app`, local dev ports).

**Password rule** (spec 044, owner decision 2026-10-04 — `password-policy.ts`): the Platform
Minimum is 8–128 characters, no composition rules, a common-password deny-list and the
Breached-Password Check (`breach-check.ts`: SHA-1 k-anonymity, prefix only, 1.5 s deadline,
fail-open with a queued re-check). A Better Auth plugin enforces it before the handler of
`/sign-up/email`, `/reset-password`, `/change-password` and `/set-password` (so a refused
password never consumes a reset token); sign-up checks it before the existing-account branch (no
enumeration). Academies may only make it stricter — `security.*` keys in `settings.ts`
(settings framework 049); a member of several academies gets the strictest minimum and the
shortest session lifetime (`security-settings.ts`; the authHandler expires an older session).

**Second-factor policy, enforced** (BL 3.1 — `factor-enforcement.ts`): an owner or admin picks
roles and a grace period on Settings → Security (`security.factor.requireFor`, `.graceDays`;
settings writes are audited). Defaults (owner decision 2026-10-18): owner, admin and finance,
14 days from the member's first sign-in under the policy; both are stricter-only, so an academy
can add roles or shorten the grace but not loosen below the default. During the grace period the apps show a banner (`mySecurity`).
After it, a covered member without a passkey or two-step keeps the session but the authHandler
empties their academy grants (`AuthData.factorEnrolmentDue`) until they enrol — identity's own
account and enrolment endpoints, sign-out and switch-tenant keep working, and the console sends
every page to Sign-in & security. API keys and Impersonation Sessions are not gated.

**Rate limits** (L.6): every public endpoint uses `lib/rate-limit.ts` (hashed keys, fixed windows,
429 + `Retry-After` via the `retryAfterHeader` middleware). `/auth/*` adds per-address limits on
the email routes (`AUTH_EMAIL_LIMITS` in `auth-rate-limit.ts`) to Better Auth's per-network one,
whose `X-Retry-After` is mirrored as `Retry-After`. Per account (7.13, `sign-in-lockout.ts`):
5 wrong passwords for one email in a 15-minute window pause password sign-in for that email
(429 `SIGN_IN_LOCKED`) until the window ends; a magic link or passkey still signs in, and a
verified owner gets one `sign-in-attempts` email. Keyed on the hashed email only — no address.

**switch-tenant and the mobile app:** the JWT carries `sid` (the session it was minted from), so
`POST /identity/switch-tenant` works with the app's JWT; it only moves a live session of the
caller (a signed-out session's JWT answers `unauthenticated`), and the app re-mints its JWT.
