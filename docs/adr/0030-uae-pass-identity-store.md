# 0030 — UAE PASS in identity: a Better Auth generic-OAuth provider, verified attributes per user, sealed Emirates ID

- Status: Accepted (consent wording EN / AR and the retention period after unlink: owner review, see "Open")
- Date: 2026-10-16
- Deciders: the owner (request 2026-10-15, `REMAINING-TASKS.md` section 16); Claude (design)
- Refines: ADR 0011 (UAE PASS sign-in and verified identity; its `uae_pass_links` level + names table, 16.6, stays and is still written on every UAE PASS sign-in)
- Rows: `REMAINING-TASKS.md` 16.3 (backend, this change); records the backend half of 16.2

## Context

UAE PASS is the UAE national digital identity: OAuth 2.0 with an OIDC-style userinfo endpoint
(`/idshub/authorize | token | userinfo | logout`, staging `stg-id.uaepass.ae`, production `id.uaepass.ae`).
Its login returns verified attributes — English / Arabic names, nationality, gender, email, mobile, the
account level (`userType`: SOP1 = mobile + email verified only; SOP2 / SOP3 = Emirates ID verified) and, for
SOP2 / SOP3, the Emirates ID number (`idn`). Academies want a verified identity for the adults who handle
children's data; families want fewer passwords.

Better Auth already authenticates everything in `services/platform/identity`. Its generic-OAuth plugin runs
a provider through the core `/sign-in/social`, `/callback/:id`, `/link-social`, `/unlink-account` and
`/sign-out` routes, with `state` bound to the browser. Two defaults conflict with what we need: it links a
provider account to an existing user **implicitly** when the provider's email is verified and matches, and
it keeps the provider's tokens on the `account` row.

## Decision

1. **Placement: `services/platform/identity`.** UAE PASS is sign-in, not product logic; any Figentra product
   in the UAE needs it. Files: `uae-pass.ts` (config, profile reduction, gate), `uae-pass-hooks.ts` (Better
   Auth wiring), `uae-pass-store.ts` (`uae_pass_identities`), `uae-pass-api.ts` (read endpoints).

2. **Provider.** `genericOAuth` with: authorize / token / userinfo on the environment's host (production host
   only in production; local, test and staging use the staging IdP); scope
   `urn:uae:digitalid:profile:general`; web `acr_values=urn:safelayer:tws:policies:authentication:level:low`
   (the mobile `…mobileondevice` variant is 16.5); **one exact redirect URI** per environment,
   `<apiBaseUrl>/auth/callback/uaepass`, used in both the authorize and the token call; the code exchange is
   back-channel with **HTTP Basic** client authentication (the secret never reaches a browser or device); no
   PKCE (UAE PASS's code flow has none — `state` binds the callback); account key = the UAE PASS `uuid`
   (never the email). Off unless both `secret("UaePassClientId")` and `secret("UaePassClientSecret")` are set.
   `GET /identity/uae-pass` (public) tells a sign-in screen whether to show the button.

3. **Who and when (the `user.validateUserInfo` gate).**
   - *Sign in* to an account already linked to this `uuid`: any user type. SOP1 is **login only** — never
     "verified".
   - *Link* (Settings → Security, `POST /auth/link-social`): only by the signed-in user, only SOP2 / SOP3,
     and the UAE PASS email must equal the account's (Better Auth's own check). A callback that would link
     because an account merely has the same email is refused (`uaepass_link_required`): **never
     auto-merged**. Mobile-number matching is not offered: numbers are reassigned more often than emails
     and Better Auth's link check is email-based.
   - *Sign up*: only when the sign-up flow asks (`requestSignUp`; `disableImplicitSignUp`), only SOP2 /
     SOP3. Minors never sign in, so no child ever has a UAE PASS link.
   - **One Emirates ID verifies one account** (`uaepass_identity_in_use`).
   - Refusals return to the caller's `errorCallbackURL` with `error=uaepass_unverified |
     uaepass_link_required | uaepass_identity_in_use | uaepass_profile_unavailable`.

4. **Verified attributes per user** in `identity.uae_pass_identities` (migration 22; global by design like
   `user`, one row per user, read only by the user themself through `GET /identity/me/uae-pass`). The
   allow-listed attributes are written after Better Auth writes the link (`account` create / update hooks)
   and replaced on every UAE PASS sign-in — UAE PASS is the source of truth for them; the account's own
   `user.name` / `email` stay the user's (`overrideUserInfo: false`). Products read the verified names from
   here (prefill, badge: 16.4 / 16.6); they never overwrite a name the user or the academy edited.

5. **The Emirates ID number is special PII.** It is read once, inside `getUserInfo`, and immediately:
   sealed (AES-256-GCM, keyring `secret("UaePassIdnEncryptionKey")`, AAD bound to the UAE PASS uuid), hashed
   (HMAC-SHA-256 keyed with `secret("UaePassIdnHashKey")`, unique column, for the duplicate check) and cut
   to its last 4 digits. Better Auth, its hooks, logs, audit and every client only ever see the profile
   without it; a read returns `•••• 1234` at most. Unset keys outside local / test refuse the sign-in
   rather than store the number in the clear. Nothing decrypts it today; a future reader must be a
   restricted, audited, human-only path.

6. **No UAE PASS token is kept.** The access token is used once for userinfo; the `account` row's token
   columns are nulled by the create / update hooks.

7. **Logout.** UAE PASS's logout endpoint (`/idshub/logout?redirect_uri=<console>/sign-in`) is the
   provider's end-session URL, so Better Auth's `POST /auth/sign-out` answers it as `url` (and `Location`)
   for any user with a UAE PASS link; the console / app follows it (16.4 / 16.5).

8. **Deletion.** Unlink deletes the row (account delete hook); deleting the user cascades; the 30-day
   erasure job deletes it in its transaction.

9. **Audit.** Linking and signing in are account-level, not academy writes, so no `audit.recorded` event
   (that stream is per academy). The service logs `uae pass identity saved` with the user type only — never
   a name, number or email. Academy-facing facts ("identity verified" on a staff credential, 16.6) are
   audited where the academy writes them.

## Consequences

- Owner steps: register with UAE PASS (16.1) for staging then production credentials; register the redirect
  URI above and the logout return URL; set the four secrets per environment.
- `validateUserInfo` is a global Better Auth gate; it is a no-op for every provider but UAE PASS.
- The hand-over from `getUserInfo` to the account hooks is an in-process map entry (≤ 60 s, sealed number
  only), so it relies on the callback running on one instance — which a single request always does.
- PII tables: root `AGENTS.md` and `services/platform/identity/AGENTS.md`.

## Open

- Consent text shown before linking (EN / AR) and the privacy-notice line naming UAE PASS: owner / legal.
- Whether verified attributes should outlive an unlink for an academy's records: today they don't.

## Revival trigger

Revisit if UAE PASS adds PKCE or signed ID tokens (switch to discovery + `requireIdTokenVerification`), if a
product needs to read the full Emirates ID (a restricted, audited reveal), or if mobile-number linking is
requested.
