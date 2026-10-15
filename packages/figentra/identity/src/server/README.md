# Identity server — the plan, not the server

This directory holds a **typed sketch** (`defineAuthServerConfig`, `ACADEMORIX_AUTH_SERVER` in
`index.ts`). It does not run Better Auth and does not import `better-auth`. The server itself is
the backend `identity` service (STATUS.md §2, Stage 4).

## What the service will do

- Mount Better Auth at `/auth` with the plugins below. Better Auth does **authentication only**.
  Tenancy, IAM and audit are ours: the `organization` plugin is **not** used.
- Expose two endpoints of its own, which the client adapter already calls:
  - `POST /identity/lookup` — identifier-first. It is unauthenticated and rate-limited, and it
    answers the same shape whether or not the email exists. The real workspace list is emailed
    ("Find your academy").
  - `POST /identity/switch-tenant` — needs an `Idempotency-Key`. It sets
    `session.activeTenantId` only after an `iam.memberships` check. Any other tenant id answers
    `404` (the client maps this to `not_a_member`), so existence never leaks.
- Run one Encore `authHandler`. It turns a session cookie, a bearer token, a JWKS-verified JWT or
  an API key into `AuthData`: `userID`, `personID`, `method` and `tenantID`. Grants come from `iam`.

## Plugins

| Plugin                             | Why                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------ |
| `bearer`                           | Mobile / M2M. Sends the `set-auth-token` response header; the app keeps it in SecureStore. |
| `jwt`                              | JWKS-verified JWTs, so the auth handler needs no DB call.                                  |
| `passkey` (`@better-auth/passkey`) | WebAuthn on web, platform passkeys on iOS / Android.                                       |
| `twoFactor`                        | TOTP, email OTP and backup codes.                                                          |
| `magicLink`                        | Single use, 15 minutes, sent with Resend.                                                  |
| `phoneNumber`                      | Phone sign-in and verification; Twilio Verify sends the code (WhatsApp, SMS fallback). |
| `apiKey`                           | API keys bound to a tenant, for integrations.                                              |
| `sso` (later)                      | SAML / OIDC for large academy groups.                                                      |

## Secrets (names only)

The service declares these with `secret("…")`. **A human sets every value** in the secret manager
for each environment. No value ever goes in a file, test, fixture, log or chat.

| Name                    | Purpose                                     |
| ----------------------- | ------------------------------------------- |
| `BetterAuthSecret`      | Signs session cookies and tokens.           |
| `GoogleClientSecret`    | Google OAuth client secret.                 |
| `AppleClientSecret`     | Sign in with Apple client secret (JWT key). |
| `MicrosoftClientSecret` | Microsoft Entra OAuth client secret.        |

Magic-link email also needs `ResendApiKey`, which is owned by the notifications / email service.

## Mobile

The app uses `@academorix/identity/native`, which keeps a bearer token in `expo-secure-store`
through `secureTokenStore`. It does not use `@better-auth/expo`, so there is no cookie jar to
manage. Console-only staff accounts are refused on mobile (`refuseOnMobile`).
