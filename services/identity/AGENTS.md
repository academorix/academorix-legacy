# identity — agent notes

- Better Auth authenticates; it never decides the tenant. Only `switchTenant` writes
  `session.activeTenantId`, and only after `membershipOf()`.
- `user`, `session`, `account`, `verification`, `jwks`, `passkey`, `twoFactor` and `persons`
  are global by design (credentials are not tenant data). `memberships` has RLS with two keys:
  the active tenant or the row's own user (`withUser`, from AuthData).
- Regenerate `migrations/1_better_auth.up.sql` with `better-auth/db/migration`'s
  `getMigrations()` whenever the plugin set changes, as a NEW migration.
- Never log a magic link, token, OTP or password.

## PII

| Data                                                 | Table                      | Class        | Notes                                                               |
| ---------------------------------------------------- | -------------------------- | ------------ | ------------------------------------------------------------------- |
| Name, email                                          | `user`                     | pii          | the user themselves; staff through memberships                      |
| Password hash                                        | `account.password`         | secret       | never read outside Better Auth                                      |
| Session tokens, IP, user agent                       | `session`                  | secret / pii | never returned except the bearer token to its owner                 |
| Users, sessions, sign-in activity (Better Auth dashboard) | Better Auth Infrastructure (external) | pii | only where secret `BetterAuthApiKey` is set (`dash()` plugin); owner decision 2026-10-03 — list it as a processor in the privacy notice |
| Demo-world account passwords (staging) | credential hash in `account` | secret | value = secret `DemoAccountPassword`, set by `ensureDemoAccount` only where the seed policy allows demo data; never logged, returned or in a file |
| TOTP secret, backup codes                            | `twoFactor`                | secret       |                                                                     |
| Passkey public keys                                  | `passkey`                  | internal     |                                                                     |
| Given / family name                                  | `persons`                  | pii          | cross-academy person; read by its user or through a membership      |
| Memberships (who belongs to which academy, personas) | `memberships`              | internal     | the user and the academy's staff                                    |
| Sign-up / magic links (local dev outbox)             | memory (local / test only) | secret       | never logged; `GET /dev/signup-outbox` is `not_found` outside local |
| Appearance preference (mode, colour preset, text size) — spec 043 | `user_preferences` | internal | global by design (per user, not per academy); read / written only by its own user (`/identity/me/appearance`); no personal data |
| Sign-up claims (SHA-256 of the claim, user id or email, times) | `signup_claims` | internal / pii (email) | global by design; the raw claim lives only in the signing-up tab; 30-min expiry, swept a day later; answers one bit via `POST /signup/status`, never exchanged for a session |
| Breached-password re-checks (email, SHA-1 prefix, HMAC of the suffix) | `breach_rechecks` | pii (email) | spec 044: queued only when the k-anonymity lookup missed its 1.5 s deadline; the suffix is stored as an HMAC keyed with `BetterAuthSecret`, never in the clear; the row is deleted once the hourly re-check settles it |
| Password-range lookups | Have I Been Pwned range API (external) | none | only the first 5 hex characters of the password's SHA-1 leave the service (`Add-Padding: true`); no key, no account data |
| Academy API keys (name, prefix, SHA-256 of the key, creator, last used) | `api_keys` (RLS ENABLE + FORCE; a hash-only lookup policy for the authHandler) | secret (hash) / internal | the secret is returned once by `POST /identity/api-keys` and never stored, logged or cached; lists show the prefix only; `settings.tenant.edit` manages; create / revoke audited |
