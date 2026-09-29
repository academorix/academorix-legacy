# identity

Better Auth (authentication only), persons, academy memberships and the app's single
`authHandler`. The Better Auth plan (plugins, secret names, session fields) is typed in
`@academorix/identity/server`; `better-auth.ts` is its runtime. The `organization` plugin is
deliberately absent: tenancy, IAM and audit are ours.

| Endpoint        | Method | Path                                | Auth     | Notes                                                                                                                                        |
| --------------- | ------ | ----------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `betterAuth`    | *      | `/auth/*path`                       | none     | Better Auth: email + password, magic link, passkey, 2FA, bearer, JWT + `/auth/jwks`                                                          |
| `lookup`        | POST   | `/identity/lookup`                  | none     | identifier-first; same shape for every address; rate-limited                                                                                 |
| `switchTenant`  | POST   | `/identity/switch-tenant`           | yes      | sets `session.activeTenantId` after a membership check; not_found otherwise; `Idempotency-Key`                                               |
| `myMemberships` | GET    | `/internal/identity/my-memberships` | internal |                                                                                                                                              |
| `addMembership` | POST   | `/internal/identity/memberships`    | internal | idempotent                                                                                                                                   |
| `createUser`    | POST   | `/internal/identity/users`          | internal | verified user + person (seed, invites)                                                                                                       |
| `me`            | GET    | `/identity/me`                      | yes      | the apps' `me()`; a `head_coach` grant opens the coach console                                                                               |
| `devSignIn`     | POST   | `/dev/sign-in`                      | none     | **local only** (`devSignInAllowed`: local cloud + development / test): a session for a seeded email, for `smoke:http`; `not_found` elsewhere |

**authHandler** (`auth.ts`): session cookie → Better Auth session; `Authorization: Bearer`
→ a JWT (verified against the `jwks` public keys, cached 5 min) or a bearer session token.
The tenant is the session's `activeTenantId` (or the JWT claim), re-checked against an
active membership; grants come from `iam.resolve`. `X-Scope-Path` is kept only when it sits
inside a granted path.

Secrets (names only): `BetterAuthSecret` (required outside local/test), `GoogleClientSecret`,
`AppleClientSecret`, `MicrosoftClientSecret` (optional; a provider is enabled only when its
secret and its `*_CLIENT_ID` are set).
