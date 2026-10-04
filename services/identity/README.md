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
| `devSignIn`          | POST   | `/dev/sign-in`                      | none     | **local only** (`devSignInAllowed`: local cloud + development / test): a session for a seeded email, for `smoke:http`; `not_found` elsewhere                                                                                         |
| `ensureDemoAccount`  | POST   | `/internal/identity/demo/accounts`  | internal | demo-world sign-in accounts only (`DEMO_ACCOUNTS`), where the seed policy allows demo data (never production): creates the verified account and sets its email + password credential — a local password from `/dev/seed`, or the secret `DemoAccountPassword` (staging). Nothing is mailed; the password is never logged or returned |

**authHandler** (`auth.ts`): session cookie → Better Auth session; `Authorization: Bearer`
→ a JWT (verified against the `jwks` public keys, cached 5 min) or a bearer session token.
The tenant is the session's `activeTenantId` (or the JWT claim), re-checked against an
active membership; grants come from `iam.resolve`. `X-Scope-Path` is kept only when it sits
inside a granted path.

Secrets (names only): `BetterAuthSecret` (required outside local/test), `GoogleClientSecret`,
`AppleClientSecret`, `MicrosoftClientSecret` (optional; a provider is enabled only when its
secret and its `*_CLIENT_ID` are set).

**Sign-up emails** (`mailer.ts`): Better Auth's verification (24 h, `autoSignInAfterVerification`)
and magic-link (15 min) emails go through notifications' internal `sendTransactionalEmail` (Resend,
`ResendApiKey` — declared in notifications; without it the email is skipped and logged redacted).
Locally and in `encore test` the link is also kept in an in-memory dev outbox read by
`GET /dev/signup-outbox`. Links are credentials: never logged. The email's `callbackURL` must be
on a trusted origin (`https://console.academorix.com`, `https://staging.console.academorix.com`, `https://*.academorix.app`, local dev ports).
