# identity — agent notes

- Better Auth authenticates; it never decides the tenant. Only `switchTenant` writes
  `session.activeTenantId`, and only after `membershipOf()`.
- `user`, `session`, `account`, `verification`, `jwks`, `passkey`, `twoFactor` and `persons`
  are global by design (credentials are not tenant data). `memberships` has RLS with two keys:
  the active tenant or the row's own user (`withUser`, from AuthData).
- Regenerate `migrations/1_better_auth.up.sql` with `better-auth/db/migration`'s
  `getMigrations()` whenever the plugin set changes, as a NEW migration.
- Never log a magic link, token, OTP or password.
- **Academy API keys are not people.** A key (`method: "api_key"`) inherits its creator's
  grants, so every service whose reads or writes need a human mounts `humanOnly`
  (`services/lib/read-only.ts`): identity, live, presence, studio-sync, **support** (granting
  support access is a consent act), **medical**, **safety** (safeguarding, medical card,
  pickup) and **messaging** (`messages.oversee`). Decision: special-category data is never
  reachable with a key, rather than reachable-and-stamped in the audit. `api-keys.test.ts`
  pins each refusal. Every other service mounts `readOnlyGuard`, which refuses writes from a
  `read` key.

## PII

| Data                                                 | Table                      | Class        | Notes                                                               |
| ---------------------------------------------------- | -------------------------- | ------------ | ------------------------------------------------------------------- |
| Name, email                                          | `user`                     | pii          | the user themselves; staff through memberships                      |
| Password hash                                        | `account.password`         | secret       | never read outside Better Auth                                      |
| Session tokens, IP, user agent                       | `session`                  | secret / pii | never returned except the bearer token to its owner                 |
| Users, sessions, sign-in activity (Better Auth dashboard) | Better Auth Infrastructure (external) | pii | only where secret `BetterAuthApiKey` is set (`dash()` plugin); owner decision 2026-10-03 — list it as a processor in the privacy notice |
| Sign-in history (time, coarse browser / OS label, new-device flag) | `sign_in_events` | pii | the user, via `GET /identity/me/security/history`; the active academy's `audit.view` staff (owner / admin) for its own members, with their name, via `GET /identity/security/sign-ins` (row 12.33); no user agent, no IP; deleted with the user |
| Phone number + verified flag | `user.phoneNumber`, `user.phoneNumberVerified` | pii | optional, for phone sign-in on mobile; unique; only the owner and Better Auth read it; `GET /identity/me` returns it to its owner once verified (spec 057 V.35); cleared by the account erase |
| Preferred name (spec 057 V.35) | `user.preferredName` | pii | global by design; written only by its own user (`PATCH /identity/me/profile`, idempotent, ≤ 60 chars, no hidden / bidi characters); returned to them on `GET /identity/me`; never audited (personal, no academy); cleared by the account erase |
| Phone numbers sent for verification (Twilio Verify, WhatsApp/SMS) | Twilio (external processor) | pii | only where the Twilio secrets are set; number and code never logged here; list Twilio as a processor in the privacy notice |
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
| UAE PASS verification level (sop1/2/3), verified EN / AR names (ADR 0011, 16.6) | `uae_pass_links` (keyed by the UAE PASS uuid = `account.accountId`) | pii | global by design; the user via `GET /identity/me`; other services get only "verified" user ids (`verifiedUsers`, internal); never the Emirates ID number; deleted by the account erase |
| Academy API keys (name, prefix, SHA-256 of the key, creator, last used) | `api_keys` (RLS ENABLE + FORCE; a hash-only lookup policy for the authHandler) | secret (hash) / internal | the secret is returned once by `POST /identity/api-keys` and never stored, logged or cached; lists show the prefix only; `settings.tenant.edit` manages; create / revoke audited |
| UAE PASS verified attributes (EN / AR names, nationality, gender, verified email + mobile, user type SOP1/2/3, UAE PASS uuid) — ADR 0030 | `uae_pass_identities` (global by design; one row per user) | pii | the user themself only (`GET /identity/me/uae-pass`); written after Better Auth writes the UAE PASS link, refreshed on each UAE PASS sign-in; deleted on unlink, user delete (cascade) and by the erasure job; never logged (the log line carries the user type only) |
| **Emirates ID number** (`idn`) — special | `uae_pass_identities.idn_sealed` (AES-256-GCM, keyring `UaePassIdnEncryptionKey`), `.idn_hash` (HMAC, `UaePassIdnHashKey`, unique), `.idn_last4` | special | read once in `getUserInfo` and sealed there; never reaches Better Auth, a hook, a log, an audit event or a client; reads return `•••• 1234` only; nothing decrypts it today; SOP1 profiles never carry one |
| UAE PASS access token | memory only, during the callback | secret | used once for userinfo; the `account` row's token columns are nulled for `uaepass` (create / update hooks) |
| UAE PASS profile (as an external IdP) | UAE PASS / TDRA (external) | pii | only where the `UaePass*` secrets are set; list UAE PASS in the privacy notice |
| Custom-domain sign-in (ADR-0014 §4, row 15.23): one-time code hash, PKCE challenge, host, tenant; child sessions with `customHost` / `parentSessionId` | `custom_host_codes`, `session` | secret (hash) / internal | global by design; codes live 60 s, single use, only the SHA-256 stored; a child session ends with its parent (sign-out) and when the academy removes the domain (`custom-domain-removed`) |
| "Open in console" handoff (spec 054 OD-4, row 4.39): one-time token hash, the phone's session, tenant; the console's child session (`parentSessionId`) | `console_handoff_tokens`, `session` | secret (hash) / internal | global by design; tokens live 60 s, single use (burnt on the first attempt), only the SHA-256 stored; the token travels only in the console URL's fragment; a browser signed in as another user keeps its session; the child session ends with the phone's |
