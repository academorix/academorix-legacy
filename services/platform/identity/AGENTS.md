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
- **Member AuthData for system jobs** (`member-auth.ts`, plan 2026-11-11 C10): internal
  `memberAuthData` builds a member's real AuthData through `authDataFor` for the assistant's
  scheduled AI workflows. Refused for any call that carries AuthData (a person's request can never
  borrow another member's grants) and for a purpose outside `MEMBER_AUTH_PURPOSES`
  (`member-auth-rule.ts`); no session, second factor, operator or impersonation; a non-member (or
  one who must enrol a second factor) answers null; what it issues carries `purpose` and
  `readOnly: true`, and every service refuses it any write (`lib/read-only.ts`
  `readOnlyAuthExposed` / `readOnlyAuthInternal`: every exposed method but GET / HEAD / OPTIONS,
  every internal endpoint tagged `writes-as-caller`); every issue is a system audit record
  (`identity.member_auth_issued`, purpose + member id). Needs the security review before any
  `ai.workflows.*` flag turns on. Never widen the purposes without that review.

- Second factors a session can carry: `totp`, `backup_code`, `passkey` and `email_code` (a code emailed to the
  member's own address for a step-up; see the PII row). `email_code` is offered only to a member with no enrolled
  factor and is never an enrolled factor. It always replaces the session's older factor label (never kept), is never
  a second factor for a realm (`realmFactorProved`, realm-policy.ts: a realm that requires one stays due), and is
  refused at send and confirm while `realmFactorDue` is set and to an authority principal
  (`step_up_authenticator_required`). Closing the academy does not accept it (`requireFreshStrongSecondFactor`,
  lib/step-up.ts); no ownership-transfer endpoint exists yet, and when one is built it must call
  `requireFreshStrongSecondFactor` too.
- **Sign-in by realm** (`docs/plans/signin-by-realm-2026-11-16.md`). A session minted on a realm's
  own host (custom-host-sign-in.ts) names its realm. One bound to an authority is an **authority
  principal** (`AuthData.principal = "authority"`, `authority`): no tenant, grants or scope, never
  operator authority, `X-Tenant-Hint` / `X-Scope-Path` ignored, rebuilt from `authority_members`
  on every request (a removal or suspension ends it at once). `lib/principal-guard.ts`, mounted by
  every service (`lib/principal-guard.test.ts` pins it), refuses it on every authenticated exposed
  endpoint not tagged `authority` or `personal`; Oversight endpoints use `authorityCaller()`. Tag
  an endpoint `personal` only when it is the person's own account and reads no academy data.
  `authority_members` / `authority_invitations` are global by design; every read filters on the
  caller's own user id or on the authority of the caller's principal.

## PII

| Data                                                 | Table                      | Class        | Notes                                                               |
| ---------------------------------------------------- | -------------------------- | ------------ | ------------------------------------------------------------------- |
| Name, email                                          | `user`                     | pii          | the user themselves; staff through memberships; an organization's owners / admins for its members (internal `userDirectory`, read at request time, never stored by tenancy) |
| Password hash                                        | `account.password`         | secret       | never read outside Better Auth                                      |
| Session tokens, IP, user agent                       | `session`                  | secret / pii | never returned except the bearer token to its owner                 |
| Users, sessions, sign-in activity (Better Auth dashboard) | Better Auth Infrastructure (external) | pii | only where secret `BetterAuthApiKey` is set (`dash()` plugin); owner decision 2026-10-03 — list it as a processor in the privacy notice |
| Sign-in history (time, coarse browser / OS label, new-device flag) | `sign_in_events` | pii | the user, via `GET /identity/me/security/history`; the active academy's `audit.view` staff (owner / admin) for its own members, with their name, via `GET /identity/security/sign-ins` (row 12.33); no user agent, no IP; deleted with the user |
| Phone number + verified flag | `user.phoneNumber`, `user.phoneNumberVerified` | pii | optional, for phone sign-in on mobile; unique; only the owner and Better Auth read it; `GET /identity/me` returns it to its owner once verified (spec 057 V.35); cleared by the account erase |
| Preferred name (spec 057 V.35) | `user.preferredName` | pii | global by design; written only by its own user (`PATCH /identity/me/profile`, idempotent, ≤ 60 chars, no hidden / bidi characters); returned to them on `GET /identity/me`; never audited (personal, no academy); cleared by the account erase |
| Character avatar (`docs/standards/ui.md`, "Avatars") | `user.avatar` (jsonb; migration 25), `user.avatarChoice` (the first set's face id, read as parts and cleared on the next save) | internal (a preference, not a likeness) | a small object of preset ids from the allow-lists in `@academorix/domain` (`parseAvatarConfig(…, "member")`), nothing else is stored (code check + column shape and size check); global by design; written only by its own user (`PATCH /identity/me/avatar`, idempotent); returned to them on `GET /identity/me`; in their data export; never audited; cleared by the account erase |
| Phone numbers sent for verification (Twilio Verify, WhatsApp/SMS) | Twilio (external processor) | pii | only where the Twilio secrets are set; number and code never logged here; list Twilio as a processor in the privacy notice |
| Demo-world account passwords (staging) | credential hash in `account` | secret | value = secret `DemoAccountPassword`, set by `ensureDemoAccount` only where the seed policy allows demo data; never logged, returned or in a file |
| Preview operator account (row 14.25) | `user` (`operator@preview.academorix.test`), credential hash in `account` | internal | created by `ensureDemoAccount` only where fakes are allowed (previews, `encore test`), password = `DemoAccountPassword`; on the support roster for the recorded inbox |
| Preview phone codes (row 14.25) | cache `identity/preview-phone/:phone` | secret (hash) | previews only (fake Twilio Verify, phone-verify.ts): SHA-256 of the number and of number + code, 10 minutes, single use, 5 attempts; the code itself only in the preview's recorded inbox |
| TOTP secret, backup codes                            | `twoFactor`                | secret       |                                                                     |
| Passkey public keys                                  | `passkey`                  | internal     |                                                                     |
| Given / family name                                  | `persons`                  | pii          | cross-academy person; read by its user or through a membership      |
| Memberships (who belongs to which academy, personas) | `memberships`              | internal     | the user and the academy's staff                                    |
| Sign-up / magic links (local dev outbox)             | memory (local / test only) | secret       | never logged; `GET /dev/signup-outbox` is `not_found` outside local |
| Appearance preference (mode, colour preset, text size) — spec 043 | `user_preferences` | internal | global by design (per user, not per academy); read / written only by its own user (`/identity/me/appearance`); no personal data |
| Sign-up claims (SHA-256 of the claim, user id or email, times) | `signup_claims` | internal / pii (email) | global by design; the raw claim lives only in the signing-up tab; 30-min expiry, swept a day later; answers one bit via `POST /signup/status`, never exchanged for a session |
| Breached-password re-checks (email, SHA-1 prefix, HMAC of the suffix) | `breach_rechecks` | pii (email) | spec 044: queued only when the k-anonymity lookup missed its 1.5 s deadline; the suffix is stored as an HMAC keyed with `BetterAuthSecret`, never in the clear; the row is deleted once the hourly re-check settles it |
| Password-range lookups | Have I Been Pwned range API (external) | none | only the first 5 hex characters of the password's SHA-1 leave the service (`Add-Padding: true`); no key, no account data |
| UAE PASS verification level (sop2/3), verified EN / AR names (ADR 0011, 16.6) | `uae_pass_links` (keyed by the UAE PASS uuid = `account.accountId`) | pii | global by design; an SOP1 login is refused before anything is stored (row 16.4); the user via `GET /identity/me`; other services get only "verified" user ids (`verifiedUsers`, internal); never the Emirates ID number; deleted by the account erase |
| Academy API keys (name, prefix, SHA-256 of the key, creator, last used) | `api_keys` (RLS ENABLE + FORCE; a hash-only lookup policy for the authHandler) | secret (hash) / internal | the secret is returned once by `POST /identity/api-keys` and never stored, logged or cached; lists show the prefix only; `settings.tenant.edit` manages; create / revoke audited |
| Custom-domain sign-in (ADR-0014 §4, row 15.23): one-time code hash, PKCE challenge, host, tenant; child sessions with `customHost` / `parentSessionId` | `custom_host_codes`, `session` | secret (hash) / internal | global by design; codes live 60 s, single use, only the SHA-256 stored; a child session ends with its parent (sign-out) and when the academy removes the domain (`custom-domain-removed`) |
| "Open in console" handoff (spec 054 OD-4, row 4.39): one-time token hash, the phone's session, tenant; the console's child session (`parentSessionId`) | `console_handoff_tokens`, `session` | secret (hash) / internal | global by design; tokens live 60 s, single use (burnt on the first attempt), only the SHA-256 stored; the token travels only in the console URL's fragment; a browser signed in as another user keeps its session; the child session ends with the phone's |
| Desktop app sign-in (backlog 3D.4): one-time code hash, state hash, PKCE challenge, the browser session, when it signed in, its custom domain, tenant; the app's own session (not a child: `parentSessionId` null, `client = 'desktop'`, user agent `AcademorixDesktop/…`); `session.client` on every session | `desktop_sign_in_codes`, `session` | secret (hash) / internal | global by design; codes live 60 s, single use (burnt on the first attempt), only SHA-256 hashes stored, bound to the PKCE challenge and the state (checked in constant time); who may mint is read from the session rows, never from the transport: a browser sign-in only (no desktop or phone app session, no console session handed over from a phone, no operator), from a console `Origin`, signed in within the smaller of 24 h and the academy's session lifetime, with a second factor proved in that time where the account has one; the exchange is public and limited per network; the app's session keeps the browser sign-in's `createdAt` (the academy lifetime is not restarted), carries its custom domain (ended with it), is listed and revocable like any other, and is ended by `POST /identity/desktop/sign-out`; created / revoked are audited (ids only), the sign-in history row is always written and the new-sign-in mail always sent |
| Emailed step-up code (sites revamp, board EditorStepUp): keyed HMAC of user + session + code (never the code), attempts, send time, the asking session's id; one mail with the code to the member's own address | cache `identity/step-up-code/:user` (`stepUpCodes`, 10 minutes) | secret (hash) | single use, bound to the session that asked (another session neither confirms it nor replaces it while it lives: refusal `identity_step_up_code_waiting_elsewhere`), 5 attempts, 3 sends per 15 minutes; never logged, returned or audited; only for a member with no authenticator app and no passkey (an enrolled member is refused at send and confirm), never for an operator or inside a support session; always stamps `secondFactor = email_code` (replacing any older label), which counts for the site editor's step-up actions (take the site offline, back to the classic site, revoke a widget key) but not for closing the academy (an ownership transfer, when built, must call `requireFreshStrongSecondFactor` too), which needs a factor from an authenticator app, a backup code or a passkey (refusal `step_up_authenticator_required` for a member with none); it is not an enrolled factor (`requireEnrolledSecondFactor`) and not a realm's second factor (`realmFactorProved`); refused at send and confirm while a realm's factor is due and to an authority principal |
