# identity

Better Auth (authentication only), persons, academy memberships and the app's single
`authHandler`. The Better Auth plan (plugins, secret names, session fields) is typed in
`@academorix/identity/server`; `better-auth.ts` is its runtime. The `organization` plugin is
deliberately absent: tenancy, IAM and audit are ours.

| Endpoint             | Method | Path                                | Auth     | Notes                                                                                                                                                                                                                                |
| -------------------- | ------ | ----------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `betterAuth`         | *      | `/auth/*path`                       | none     | Better Auth: email + password, magic link, typed email code (`POST /auth/sign-in/email-otp`, below), Ops sign-in (`/auth/operator-sign-in/*`, below), passkey, 2FA, bearer, JWT + `/auth/jwks`                                                                                                                                                  |
| `lookup`             | POST   | `/identity/lookup`                  | none     | identifier-first; same shape for every address; rate-limited                                                                                                                                                                         |
| `rotateApiKey`       | PUT    | `/identity/api-keys/:keyId/rotate`  | yes      | new secret shown once, same name / scope / permissions / expiry; the old key is revoked in the same transaction; audited (revoked + created, reason "rotated") |
| `resetOperatorFactor` | POST  | `/internal/identity/operator-factor-reset` | internal | support only: deletes the target's TOTP + passkeys, ends their sessions, emails `factor_removed` |
| `sendStepUpCode`     | POST   | `/identity/me/step-up/code`         | yes      | emails a 6-digit code to the member's own address (valid 10 minutes, one live code, 5 guesses, 3 sends per 15 minutes; the answer carries the address masked); `stepUp({ code })` accepts it and stamps `secondFactor = email_code` (never an operator surface, not an enrolled factor); refused for an operator and in a support session; `Idempotency-Key` |
| `switchTenant`       | POST   | `/identity/switch-tenant`           | yes      | sets `session.activeTenantId` after a membership check; not_found otherwise; `Idempotency-Key`                                                                                                                                       |
| `removeFromAcademy`  | POST   | `/identity/academy/members/:userId/remove` | yes | ACA-2773 "Remove from academy": `iam.grants.manage` on the academy root + a fresh second factor; only an owner removes an owner; never yourself; ends the membership, grants, invites, sessions in that academy and the person's API keys (below); `Idempotency-Key`; flag `identity.academyRemoval` |
| `leaveAcademy`       | POST   | `/identity/academy/leave`           | yes      | ACA-2773 "Leave this academy": the session's academy, a fresh second factor, refused for the only owner; the same effects; `Idempotency-Key`; flag `identity.academyRemoval` |
| `endAcademyAccess`   | POST   | `/internal/identity/academy-access/end` | internal | ACA-2773: tenancy, when an organization (an owner, or its directory: SCIM / single sign-on) took away a person's only way into an academy |
| `myMemberships`      | GET    | `/internal/identity/my-memberships` | internal |                                                                                                                                                                                                                                      |
| `secondFactorEnrolled` | GET    | `/internal/identity/me/second-factor` | internal | whether the caller has a passkey or two-step verification; asked by `lib/step-up.ts` `requireEnrolledSecondFactor` before money moments (row 20.7)                                                                                   |
| `addMembership`      | POST   | `/internal/identity/memberships`    | internal | idempotent                                                                                                                                                                                                                           |
| `createUser`         | POST   | `/internal/identity/users`          | internal | verified user + person (seed, invites)                                                                                                                                                                                               |
| `me`                 | GET    | `/identity/me`                      | yes      | the apps' `me()`; a `head_coach` grant opens the coach console                                                                                                                                                                       |
| `registerAccount`    | POST   | `/signup/account`                   | none     | self-serve sign-up (`?plan=free`): Better Auth account + verification email, or a magic link when `password` is null; same answer for every address (an existing one gets an "account exists" email); 20 / h per IP, 5 / h per email |
| `resendVerification` | POST   | `/signup/resend`                    | none     | a new verification link; same answer for every address; shares the sign-up limits                                                                                                                                                    |
| `signupOutbox`       | GET    | `/dev/signup-outbox`                | none     | **local / test only** (`devSignInAllowed`): the last link emailed to an address (no Resend locally); `not_found` elsewhere                                                                                                           |
| `accountStatus`      | POST   | `/internal/identity/account-status` | internal | the caller's verified flag + person (created on first use) for tenancy's `createAcademy`                                                                                                                                             |
| `mySecurity`         | GET    | `/identity/me/security`             | yes      | spec 044 (L.37): the caller's passkeys, two-step (TOTP), backup codes left, and the active academy's requirement (`none` / `recommended` / `required` + `graceEndsAt`, `enrolmentDue`) from settings `security.factor.requireFor` / `.graceDays`; stamps `memberships.factor_grace_started_at` the first time the policy covers the member, clears it when it stops |
| `nativePasskeyOptions` | POST | `/identity/me/passkeys/native/options` | yes (bearer session token) | the app's passkey creation options (Better Auth `generatePasskeyRegistrationOptions` run server-side); the challenge cookie comes back as an opaque `challenge` (apps/academorix/docs/src/internal/adr/0005) |
| `nativePasskeyVerify` | POST  | `/identity/me/passkeys/native/verify` | yes (bearer session token) | stores the platform-created passkey; the WebAuthn origin must be one of `envConfig().passkeyNativeOrigins` (iOS `https://<rp id>`, Android `android:apk-key-hash:…` once `ANDROID_SIGNING_CERT_SHA256` is set), else `failed_precondition`; `Idempotency-Key` |
| `deviceKeyOptions` | POST | `/identity/me/device-keys/options` | yes (tag `authority`) | ACA-810, ADR 0076: WebAuthn creation options for binding this device as a **device key** for `purpose` (`oversight` / `workforce`): platform authenticator, user verification required, attestation `direct`, ES256 / RS256, its own user handle (never the sign-in passkey's); needs a fresh second factor; the challenge is kept as a SHA-256 for 5 minutes, single use; 20 / h per person |
| `addDeviceKey` | POST | `/identity/me/device-keys` | yes (tag `authority`) | verifies the platform's answer (`device-proof.ts`, `@simplewebauthn/server`) and stores the public key, counter and attestation (`none` stored as unverified); at most 5 live keys per person and purpose; security event `passkey.added` with `kind: device_key`; `Idempotency-Key`; every failure the same `identity_passkey_could_not_be_verified_try` |
| `listDeviceKeys` | GET | `/identity/me/device-keys?purpose=` | yes (tag `authority`) | the person's own live device keys (credential id, label, attestation, device type) |
| `removeDeviceKey` | DELETE | `/identity/me/device-keys/:credentialId?purpose=` | yes (tag `authority`) | revokes one of the person's own keys; another person's or an unknown key is `identity_not_found`; security event `passkey.removed` |
| `deviceProofOptions` | POST | `/internal/identity/device-proof/options` | internal | request options for signing a product's own single-use challenge with the person's keys for the purpose (`bound: false` = bind first) |
| `verifyDeviceProof` | POST | `/internal/identity/device-proof/verify` | internal | the one verifier for Oversight and Workforce: the assertion is over exactly the product's challenge, by the person's live key for the purpose, user verified, accepted origin, counter moving forward (compare-and-set); answers `ok: false, refusal: device_proof_refused` for every failure, never throws for a bad proof |
| `passwordPolicy`     | POST   | `/identity/password/policy`        | none     | spec 044: the effective password rule (`minLength`, `maxLength`, `breachCheck`) — the platform's, or a reset token's account's strictest academy rule; sensitive                                                                                                  |
| `breachRecheck`      | POST   | `/internal/identity/breach-recheck` | internal | hourly cron `identity-breach-recheck` (`jobs.ts`): re-asks the range API for passwords accepted while it was down; emails `password_breached`                                                                                                 |
| `devSignIn`          | POST   | `/dev/sign-in`                      | none     | **local only** (`devSignInAllowed`: local cloud + development / test): a session for a seeded email, for `smoke:http` and the e2e personas; `secondFactor: true` stamps it as signed in with a factor (row 20.7 test world, never `secondFactorAt`); `not_found` elsewhere                                                                                         |
| `devSeedSignIn`      | POST   | `/auth/dev/seed-sign-in`            | none     | **test environments only** (`testEnvOnly`: local, dev, previews, staging-gcp / staging-aws; never production, where the Better Auth plugin isn't even registered): Dev tools "Sign in now" for a **seed account** (`DEMO_ACCOUNTS`) only, and only while every academy it belongs to is a demo academy the seed created (`tenancy.demoTenantIds`; otherwise the same 403), with a valid Cloudflare Access token (`Cf-Access-Jwt-Assertion`) outside local (team `academorix.cloudflareaccess.com`, AUDs in `cfAccess.*`; previews have none, so previews have no Dev tools; apps/academorix/docs/src/internal/runbooks/testing.md "Backend hooks"); sets a normal session cookie, or with `handoff: true` (the staging console's Worker forwards it from its own origin, after verifying the token itself: RS256, `iss`, `aud`, `exp`, fail closed; its `CF_ACCESS_AUD` comes from Infisical `/ci` at deploy, and staging-aws's hosts have none until their own Access app exists) answers a one-time console hand-off redeemed at `POST /auth/console-handoff/redeem` instead; audited `auth.dev_sign_in` per academy with the Access identity as a salted hash; other addresses 403, a refused guard `not_found` |
| `ensureDemoAccount`  | POST   | `/internal/identity/demo/accounts`  | internal | demo-world sign-in accounts only (`DEMO_ACCOUNTS`), where the seed policy allows demo data (never production): creates the verified account and sets its email + password credential — a local password from `/dev/seed`, or the secret `DemoAccountPassword` (staging). Nothing is mailed; the password is never logged or returned |

**authHandler** (`auth.ts`): session cookie → Better Auth session; `Authorization: Bearer`
→ a JWT (verified against the `jwks` public keys, cached 5 min) or a bearer session token.
The tenant is the session's `activeTenantId` (or the JWT claim), re-checked against an
active membership; grants come from `iam.resolve`. `X-Scope-Path` is kept only when it sits
inside a granted path.

Secrets (names only): `BetterAuthSecret` (required outside local/test), `GoogleClientSecret`,
`AppleClientSecret`, `MicrosoftClientSecret` (optional; a provider is enabled only when its
secret and its `*_CLIENT_ID` are set), `TwilioAccountSid`, `TwilioAuthToken`,
`TwilioVerifyServiceSid` (phone sign-in is off unless all three are set).

**Sign-up emails** (`mailer.ts`): Better Auth's verification (24 h, `autoSignInAfterVerification`)
and magic-link (15 min; for an existing account the same email carries the six-digit sign-in code, 10 min) emails go through notifications' internal `sendTransactionalEmail` (Resend,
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
settings writes are audited). Defaults (owner decisions 2026-10-18 and P-10, 2026-11-10): owner,
admin, finance and front desk, 14 days from the member's first sign-in under the policy; both are
stricter-only, so an academy can add roles or shorten the grace but not loosen below the default. During the grace period the apps show a banner (`mySecurity`).
After it, a covered member without a passkey or two-step keeps the session but the authHandler
empties their academy grants (`AuthData.factorEnrolmentDue`) until they enrol — identity's own
account and enrolment endpoints, sign-out and switch-tenant keep working, and the console sends
every page to Sign-in & security. API keys and Impersonation Sessions are not gated.

**Rate limits** (L.6): every public endpoint uses `lib/rate-limit.ts` (hashed keys, fixed windows,
429 + `Retry-After` via the `retryAfterHeader` middleware). `/auth/*` adds per-address limits on
the email and phone routes (`AUTH_EMAIL_LIMITS` in `auth-rate-limit.ts`) to Better Auth's per-network one,
whose `X-Retry-After` is mirrored as `Retry-After`. The per-address count runs in a `before` hook on the
body Better Auth parsed, so a form-encoded sign-in or sign-up counts like JSON; a phone route keys only on
an E.164 number and refuses anything else (ACA-2197). The typed sign-in code (`/sign-in/email-otp`) has no
per-address rule (CN-7): its tries are counted per browser-bound code (`CODE_TRIES_PER_BROWSER`, 10 per 15 minutes,
fail-closed) only after the F46 browser check passes, so junk codes posted for an address never lock it out.
The phone-number password reset
(`/phone-number/request-password-reset`, `/phone-number/reset-password`) is switched off: no client
uses it, and reset is by email (`password-reset.ts`). A signed-in caller of `/phone-number/send-otp`
(attaching or changing their own number, or any number: each is a paid Twilio send) is also capped per user:
5 codes an hour and 10 distinct numbers a day (`PHONE_SEND_USER_LIMITS`, counted in `sendOTP` before the send,
keyspace `phoneSendUserAttempts`); a refusal is the same 429 and one `phone code cap reached` warn line with the
cap and user id, never the number (ACA-2221). Unlike every other limit this cap fails closed (a cache error refuses
the send), and a number is admitted to the daily count by atomic increments only, so parallel sends cannot pass it; a cache error in the middle of admitting a number undoes that admission instead of leaving the number refused for the day (ACA-2231). A cache error is logged with the cap `unavailable`, never `codes` or `numbers`, so the alert tells an outage from abuse; `Retry-After` is the end of the clock hour for `codes`, midnight UTC for a number refused for the day, and `PHONE_PAIR_DECIDING_RETRY` seconds for a double tap whose twin is still deciding (ACA-2225). Every send that reaches Twilio, signed in or not, also spends a platform-wide budget of 500 codes per clock hour (`PHONE_SEND_GLOBAL_LIMIT`, `capPhoneSendGlobal`); past it, send-otp answers the same 429 until the hour ends and logs `phone code cap reached` with the cap `global` (and the user id when signed in), so many accounts cannot add up to an unbounded bill. It fails open on a cache error, since the per-user cap already fails closed (ACA-2225). `/update-user` cannot set a number. Per account (7.13, `sign-in-lockout.ts`):
5 wrong passwords for one email in a 15-minute window pause password sign-in for that email
(429 `SIGN_IN_LOCKED`) until the window ends; a magic link or passkey still signs in, and a
verified owner gets one `sign-in-attempts` email. Keyed on the hashed email only — no address.

**switch-tenant and the mobile app:** the JWT carries `sid` (the session it was minted from), so
`POST /identity/switch-tenant` works with the app's JWT; it only moves a live session of the
caller (a signed-out session's JWT answers `unauthenticated`), and the app re-mints its JWT.

## Sign-in by emailed code (console revamp R1-07)

Beside the link, "a link or a manual 6-digit code" (`sign-in-code.ts`, rules in `sign-in-code-rule.ts`). One
request (the link's, `POST /auth/sign-in/magic-link`), one email: for an existing account it carries the link and
a six-digit code; the person opens the link or types the code in the tab where they started
(`POST /auth/sign-in/email-otp`, body `{ email, otp }`, Better Auth's `emailOTP` plugin, sign-in type only).

- Code: 6 digits, valid 10 minutes, single use, 5 wrong tries then dead (the 6th is refused whatever it carries),
  a new request replaces it. Stored in `verification` as `<HMAC-SHA-256 keyed with BetterAuthSecret>:<tries>`,
  never in the clear. The link keeps its 15 minutes. Using the code retires the address's links; opening a link
  retires nothing (a mail scanner may open it, and the code must still work for the person).
- Bound to the asking browser (F46): the link request sets an HttpOnly cookie for every address, known or not, and
  an issued code stores its keyed hash beside it. A code typed without that cookie gets the one refusal before
  Better Auth looks at it, so it costs none of the five tries; a forwarded mail signs in nowhere else.
- One refusal: wrong, expired, dead after 5 tries, never issued and "no such account" all answer
  `400 { code: "INVALID_OTP", message: "Invalid OTP" }` (the plugin's `OTP_EXPIRED` and `TOO_MANY_ATTEMPTS` are
  folded into it), because those two exist only for an address holding a code and would show, in an invite-only
  academy, whether an address has an account. A rate limit is `429`.
- Limits: no per-address rule (CN-7, so junk codes posted for an address never lock it out); tries are counted per
  browser-bound code (`CODE_TRIES_PER_BROWSER`, 10 per 15 minutes, fail-closed) after the browser check, plus per
  network (`SIGN_IN_CODE_NETWORK_LIMIT`, 10 a minute). Across codes the bound is the link request's own
  per-address limit: each code is one request and five tries at most.
- The code never creates an account (`disableSignUp`); the session records no second factor (the member is asked
  for one as after a link); sign-in history and the new-sign-in mail are those of a link. The plugin's other
  routes (`DISABLED_CODE_PATHS`) answer 404. Ops refuses this route from its origin (below).
- Local / test: the code is in `GET /dev/signup-outbox` (`entry.code`), `not_found` elsewhere. Password sign-in
  is unchanged.

## Ops sign-in: a passkey or a work-email code (R1-14)

An operator signs in to Ops with a passkey, or with the one-time link or six-digit code of an email sent to the
work address (`operator-sign-in.ts`, behind the platform flag `identity.operatorSignIn`, on in every environment
with a kill switch). There is no sign-up.

- `POST /auth/operator-sign-in/request` `{ email, challenge, locale? }`: the same answer after the same time for
  every address. Only an account on the operator roster gets a request row and an email, which carries a one-time
  link (`<ops>/sign-in/link#t=<token>`, the token in the fragment) and a six-digit code. Both live ten minutes,
  work once and belong to one row; a new request voids the earlier ones. `challenge` is the SHA-256 of a verifier
  the asking browser keeps, so the row works only from that browser.
- `POST /auth/operator-sign-in/link` `{ token, verifier }` or `POST /auth/operator-sign-in/code`
  `{ email, code, verifier }` consumes the row and creates the session; five wrong tries void it. A link opened in
  another browser has no verifier: the page points to the code, typed in the tab that asked.
- Limits are per address AND network, never per address alone (CN-7, CN-8: a stranger must not use up an
  operator's allowance): requests 1 per 45 s and 5 per 15 min, 20 per 15 min per network; link and code tries
  10 per 15 min, 30 per network (`OPERATOR_SIGN_IN_LIMITS`). The try limits fail closed.
- The console's own sign-in routes are not Ops ways in: from the Ops `Origin` they answer
  `403 OPS_IS_PASSWORDLESS` (`OPS_REFUSED_PATHS`); the console's typed code is refused there even with the flag
  off (`OPS_ALWAYS_REFUSED_PATHS`). The same account's password, if it has one, still works on the console.
- The session has no second factor. Support's `operatorWith` refuses every operator action until one is proved;
  the gate offers `POST /identity/me/step-up` (an account that has a factor) or enrolment (one that has none).
- Enrolment (`ENROL_START_PATHS`): an operator may add a passkey or turn on two-step verification only when the
  session already proved a factor, or the account has none and its roster entry is "invited, not yet enrolled"
  (seven days from an invite or an approved factor reset; until an approved recovery's usable time ends). So the
  inbox alone never gives a factor.

## Backup codes for every account and the operator floor (ACA-2764)

- **Every account with a second step has backup codes**, not only operators: ten are made when the account's first
  factor of any kind turns on (an authenticator's first code, or a passkey registration on an account with none
  left; `settleFactorOn`). A passkey added in the console or the app hands them back in its answer (the native
  route `POST /identity/me/passkeys/native/verify` returns them outside the idempotency record, so a replay never
  carries a code) and the page shows them once with copy and download (console) or save / share (mobile).
- **Regenerating** (`/two-factor/generate-backup-codes`) needs a factor proved in the last ten minutes, voids every
  earlier code, sends the `backup_codes_regenerated` email (the factor-changed alert, "backup codes regenerated", in
  the account's language) and records `backup_codes.regenerated` (a count, never a code).
- **Accepted** at the sign-in's second step, at step-up (`POST /identity/me/step-up` takes a backup code on an
  account with a passkey and no authenticator) and at the lock screen; a reused code gets the same single refusal as
  a wrong one.
- **`GET /identity/me/security`** reports `backupCodesRemaining` for any account with a factor and
  `backupCodesNeeded` (a factor, no unused code). The apps show "N of 10 left" on Sign-in and security (console
  card, mobile row and screen) and nudge at 2 or fewer (`backupCodesView`, `@academorix/identity`).
- **Members**: where the academy requires a second step for the role (`security.factor.requireFor`), the
  requirement is a factor AND unused backup codes (`factor-enforcement.ts`, `securityStatusFrom`): past the grace
  period a member with a factor but no codes keeps the session, loses the academy's grants and is sent to make codes.
- **Operators, server rule** (`operatorEnrolmentComplete`, backup-code-rule.ts): Ops opens only with TWO second
  factors (a passkey and the authenticator app, or two passkeys) plus unused backup codes. Below it the authHandler
  keeps the session's factor stamp (so it can add the missing factor) but sets the operator state to `enrol`, which
  every operator surface refuses (`operatorSessionBlock`, refusal `operator_enrolment_incomplete`). Ops's gate shows
  what the account has and offers what is missing (board AuthSetup). Only a complete answer is cached (60 s); a
  removed factor or the last code spent closes Ops again within that minute.
- **TOTP window pinned** to six digits, 30 seconds and ±1 step (`TOTP_POLICY`; `totp-window.test.ts` proves ±1
  accepted and ±2 refused through Better Auth's real route).

## Second-factor fallbacks, backup codes and operator recovery (ACA-2707)

The owner was locked out of staging Ops on 28 Nov 2026: one passkey (iCloud Keychain), no authenticator app, no
backup codes, and a passkey prompt that failed in the browser with "use a code" offered but no code to use. What
holds since:

- **Every enrolled factor is offered, from the server.** After the first factor (the email link or code) the page
  reads `GET /identity/me/security` (a signed-in endpoint: nothing about an account's factors is answered before
  the first factor) and offers each enrolled way: a passkey, an authenticator code, a backup code, with a "Use
  another way" switch between them (`@academorix/web-ui/lock`, the one panel the lock screen, Ops's "Confirm it's
  you" and the console share). "Use a code" words appear only when a code path exists.
- **WebAuthn failures in plain words, one map for every app** (ACA-2765: `passkeyFailure` in
  `@academorix/domain`, re-exported by `@academorix/identity`; Ops, the console, the realm pages' sign-in host,
  Oversight and the app, whose `react-native-passkey` codes are renamed first): `NotAllowedError` / `AbortError` /
  `TimeoutError` is "the passkey prompt was closed or timed out", announced as a status; `SecurityError` is "this
  passkey belongs to another Academorix address"; `InvalidStateError` while adding is "this device already has a
  passkey for you", while signing in (and `NotFoundError`) "no passkey for this account on this device";
  `NotSupportedError` is "this browser can't use passkeys"; anything else, and the server refusing the assertion,
  is generic. "…or use another way" only when the account has one (`canUseCode`); the server's own passkey refusal
  never offers a code.
- **Every failed ceremony is reported, value-free** (`passkey-client-report.ts`):
  `POST /identity/passkey/client-failed` with the ceremony, the error name and the app, each read against the
  shared lists; the server adds the host it was called from (ours, else "other"; the app: "app") and records a
  `passkey.client_failed` security event and an info log. Admitted with a session (a locked one too, not in a
  support session) or, signed out, with the single-use challenge of a sign-in ceremony this server issued
  (`passkey-report-challenges.ts`: its SHA-256 for 10 minutes, remembered by Better Auth's options hook and the
  native options route); rate-limited per member and per network; anything not admitted answers
  `recorded: false`. The console and the app add the same three facts as one Sentry breadcrumb (category
  `passkey`). It replaces `POST /identity/me/step-up/passkey/failed` and its `passkey.ceremony_failed` rows
  (the action stays for rows already written).
- **Backup codes are identity's own and hashed** (`backup-codes.ts`, `backup-code-rule.ts`, migrations 38 and 39).
  Ten codes ("k7m2q-x9p4t"), made at every enrolment (the answer of `/two-factor/enable` and
  `/passkey/verify-registration` carries them, so enrolment cannot finish without them; Ops shows them, with
  "save them", before its gate opens). The codes from `/two-factor/enable` are **pending**: the app is not on until
  its first code (`/two-factor/verify-totp`), so until then they prove nothing and the account's saved codes stay;
  that first code makes them the account's codes and forgets the old ones in one transaction. Codes are shown once, stored as an HMAC-SHA-256 under `BetterAuthSecret` (read through
  `readAppSecret`), compared in constant time against every stored code, and spent by one guarded `UPDATE` (two
  requests with one code: exactly one wins). New codes (`/two-factor/generate-backup-codes`) need a factor proved in
  the last ten minutes on the session (a password is not one) and replace all ten. `/two-factor/view-backup-codes`
  never answers. The sign-in's second step (`/two-factor/verify-backup-code`) and the step-up both read identity's
  table; Better Auth makes no codes of its own (`customBackupCodesGenerate: () => []`) and its older stored codes
  are never accepted (those accounts make new ones after a fresh factor). Wrong codes of both kinds share one counter
  and one lockout (ten in a row, fifteen minutes): Better Auth's `twoFactor.failedVerificationCount / lockedUntil`
  for an account with an app, `factor_lockouts` otherwise.
- **Enrolment needs a real factor.** An account that already has one adds or re-keys one (`/two-factor/enable`,
  `/passkey/generate-register-options`, `/passkey/verify-registration`) only from a session that proved an
  authenticator code, a backup code or a passkey in the last ten minutes (an enrolment ends with new codes, so it
  asks what new codes ask), or the next sign-in after an approved operator recovery. A magic link, a password, the
  emailed code or anything else the inbox gives never enrols a factor on such an account. The request that turns a
  new factor on (an authenticator's first code, a passkey registration) spends every approval still usable for the
  account, records `operator_recovery.used` (with the factor) and makes the account's backup codes in ONE transaction
  (`settleFactorOn`, operator-recovery-store.ts; two such requests at once: exactly one spends), keyed by the account:
  Better Auth replaces the session when an authenticator's first code turns two-step on, so it is never looked up
  through that session. For an authenticator "turned on" means THIS request found two-step off (noted before the
  route) and left it on, never "pending codes exist": a set-up whose pending codes are gone still ends with ten new
  codes, in the first code's answer.
- **What an approval opens (D4, deny by default).** Only `RECOVERY_ENROL_PATHS` (operator-recovery-rule.ts, pinned
  by a test): `/two-factor/enable` (a NEW secret; Better Auth refuses it while an authenticator is on) and the
  passkey registration routes, plus the first code of that new set-up. Never `/two-factor/get-totp-uri` (it returns
  the account's EXISTING secret), the backup codes, turning two-step off, removing or renaming a passkey, or any
  account change. The next sign-in after an approval, and any operator's new session, drops an authenticator set-up
  started and never confirmed (`dropStaleTotpSetUp`), so the only set-up a first code can turn on is one made, with
  its codes, in that session.
- **Operator recovery** (`operator-recovery.ts`, `operator-recovery-rule.ts`; Ops endpoints in
  `support/operator-recovery.ts`). "Can't use any of these?" after the email link files a request
  (`POST /identity/me/operator-recovery`; operators on the roster only; asking again returns the open one). It waits
  24 hours by default (the platform setting `identity.operatorRecovery.waitHours`, 24 to 168: it can lengthen the
  wait, never shorten it). The requester may withdraw it while it is pending
  (`POST /identity/me/operator-recovery/cancel`, recorded). Then ANOTHER operator holding `platform_config` approves or
  declines it (`PUT /support/operator/recovery-requests/:id/decision`, a reason, and their own factor proved in the
  last ten minutes; identity re-reads the roster and re-checks freshness itself). Self-approval, an approver
  without `platform_config` or a fresh factor, and an approval inside the wait are refused and recorded. An approval
  clears the requester's factors in the same transaction (passkeys, authenticator, backup codes, code lockout, every
  session: `resetOperatorFactorIn`, operator-factor-reset.ts) and the Support Service reopens their enrolment window
  until the approval's usable time (`reopenEnrolment`), so the requester's NEXT sign-in (a session made after it)
  enrols one passkey or authenticator app within 24 hours of the approval (`RECOVERY_USABLE_MS`, a constant), with
  new backup codes, even on an account that had a factor it never proved (the wave 0 enrolment deadlock: identity's
  own recovery check covers the enrol routes even if the window could not be reopened). Until a new factor is proved,
  that session changes nothing on the account (the account-change guard refuses while a recovery approval is usable).
  It stamps no factor and grants no operator authority, and the email alone restores nothing. A pending request waits for a decision; an approval not used in time reads as lapsed, recorded the first
  time it is read. The requester and every `platform_config` operator are emailed (no link that signs in, no code, no
  address of anyone else). Every step is a security event in the Ops realm (`operator_recovery.*`) and the decision
  is in the operator trail.

- **"Reset second step" on the roster takes two operators** (ACA-2707 wave 0; `operator-factor-reset-requests.ts`,
  `operator-factor-reset-rule.ts`, migration 46; Ops endpoints in `support/operator-factor-reset.ts` and
  `resetOperatorFactor` in `support/ops-platform.ts`). An operator holding `roster` asks, with a reason and a fresh
  factor of their own (`PUT /support/operator/roster/:userId/reset-factor`; never for themselves, only for someone
  on the roster; asking again returns the pending request). Nothing is cleared by asking. ANOTHER operator holding
  `roster` or `platform_config` approves (`PUT /support/operator/factor-resets/:id/decision`, a reason and their own
  factor proved in the last ten minutes) within 24 hours; the asker approving (single approver) and the target
  deciding their own reset are refused and recorded. The approval clears the target's factors and sessions in its
  own transaction and the roster entry goes back to "invited, not yet enrolled" for seven days. Another operator may
  decline, the asker may withdraw, and a request nobody decides lapses (recorded when read). Every step is an
  `operator_factor_reset.*` security event and an operator-trail line; the possible approvers are emailed without
  a name or a link.

Runbook notes (outside the ACA-2707 threat model, or residual by design; one line each):

- A hostile shell or database admin on the box or in the cloud, a compromised device or browser, phishing of the
  WebAuthn ceremony itself, and denial of service beyond the existing limiters are not defended here.
- An approval lets ANY sign-in made after it enrol, for 24 hours, not one browser; it is spent by the first new
  factor. Binding it to the requesting browser is a later decision.
- Two passkey registrations racing inside one recovery session can both finish (the approval is still spent once,
  with one set of codes); both keys are the session holder's own, so no factor is gained without one.
- A pending recovery request stays pending if the requester later proves a real factor; they withdraw it, or an
  approver declines it (both recorded). It is never closed silently.
- An approved recovery or reset clears every factor of the target, so a device they still hold stops working too;
  they set up a new factor (with new codes) on the next sign-in.
- Wrong codes sent at the same instant can pass the ten-failure lockout by a few (count after check); the step-up
  limiter (5 per 15 minutes) and the sign-in challenge (5 tries) bound it.
- Oversight's step-up (`apps/oversight/oversight/src/components/step-up/step-up.tsx`) and the mobile two-step screen still take only a
  six-digit code: no backup code or "Use another way" there yet.

### Passkeys: one relying party per environment

The rp id is `envConfig().passkeyRpId`, pinned per environment by `services/platform/service-kit/__tests__/passkey-rp-id.test.ts`, with the
Ops origin a registrable suffix match for it (otherwise the browser refuses the ceremony):

| Environment | Ops origin | rp id |
| --- | --- | --- |
| local | `http://localhost:3300` | `localhost` |
| staging (Encore Cloud / GCP) | `https://staging.ops.academorix.com` | `academorix.com` |
| staging-aws | `https://ops.academorix.online` | `academorix.online` |
| production | `https://ops.academorix.com` | `academorix.com` |

The rule: **a passkey belongs to one environment's database.** Staging and production keep separate databases, so a
passkey enrolled on staging is not usable on production and the other way round, even though both use the rp id
`academorix.com` and the browser may offer it (the server finds no such credential for the account; the page says
"No passkey for this address on this device"). staging-aws is its own relying party (`academorix.online`): a
passkey from `academorix.com` is never offered there. Enrol a passkey (and save the backup codes) once per
environment you use. The `dev` host set on workers.dev (a public suffix) cannot run passkeys in Ops at all (its rp
id is the console's own host); use the authenticator or the backup codes there.

## Staging and production stop trusting each other (ACA-2766)

**The rule: an environment trusts only its own hosts.** Nothing an environment accepts as an Origin, a return
address, a passkey relying party, a cookie or an Ops claim belongs to another environment.

| What | Production | staging (Encore Cloud) | staging-aws | dev / preview | local, `encore test` |
| --- | --- | --- | --- | --- | --- |
| Trusted origins (`envConfig().trustedOrigins`) | `*.academorix.com` (academy hosts only), `app.`, `auth.`, `console.`, `*.console.`, `ops.`, `*.academorix.app` | `staging.console.academorix.com`, `staging.ops.academorix.com` | `*.academorix.online`, `ace.academorix.online` | its own workers.dev Workers, exactly | the local dev servers |
| Passkey rp id | `academorix.com` | `academorix.com` (until the host move below) | `academorix.online` | the console's own host | `localhost` |
| Session cookie (`cookiePrefix`) | `__Secure-better-auth.*`, `Secure`, `Domain=academorix.com` | `__Secure-academorix-staging.*`, `Secure`, host-only | `__Secure-better-auth.*`, `Secure`, `Domain=academorix.online` | `__Secure-better-auth.*`, `Secure`, host-only | `better-auth.*`, plain, host-only |
| Ops claim host (`opsClaimHostsFor`) | `ops.academorix.com` | `staging.ops.academorix.com` | `ops.academorix.online` | none (no claim needed) | any (tests mint each) |
| iOS `webcredentials:` (`apps/academorix/mobile/app.config.ts`) | `academorix.com` | `academorix.com` | `academorix.online` | app.json's | app.json's |

- There is no shared static list: `@academorix/identity`'s sketch has no `trustedOrigins` any more, and
  `trustedOriginsFor` adds only the app scheme and, on a local run, the dev servers to the environment's list.
- Production's `https://*.academorix.com` is matched by Better Auth across dots, so it would let
  `staging.console.academorix.com` through on its own. The origin guard (`site-origin-guard.ts`, on every `/auth/*`
  route and in the authHandler) refuses every host the wildcard covers that is not one academy label, so every staging
  host is refused by production with a 403. `env-trust.test.ts` runs a real Better Auth instance with each
  environment's lists to prove it, both ways.
- Cookies are `Secure` and `__Secure-` named explicitly (`auth-cookies.ts`), not left to Better Auth's guess from the
  base URL's scheme. A domain-wide cookie is always `Secure`. `__Secure-` only keeps a plain-HTTP page from planting or
  overwriting a cookie; it does not stop a sibling HTTPS host under academorix.com from setting one of the same name.
- Staging's cookies have names of their own (`cookiePrefix` `academorix-staging`). Every staging host is under
  academorix.com, so the browser sends production's `Domain=academorix.com` cookies to staging next to staging's own,
  and Better Auth keeps the last value of a repeated name: one shared name would let staging read production's token
  or lose its own session to it. Production keeps Better Auth's default `better-auth` (no production session is lost);
  staging-aws, dev, previews and a local run are on other sites, where production's cookie never arrives.
  `env-trust.test.ts` checks that no staging cookie name equals a production one, and that the origin guard's
  session-cookie check (`site-hosts.ts`) still knows every environment's name. Staging people sign in again once after
  the rename (the old host-only cookie is ignored and expires).
- The mobile build lists the relying party of the API it is built for (`EXPO_PUBLIC_API_URL`); the table is pinned to
  `passkeyRpId` by `services/platform/service-kit/__tests__/passkey-rp-id.test.ts`.
- Still shared and out of this rule's reach today: the API's CORS list (`services/encore.app` is one file for every
  environment; Better Auth's origin check and the origin guard above are what decide sign-in), the staging rp id, and
  the browser still sending production's domain-wide cookie to staging's hosts (staging ignores it by name; only a
  staging on another registrable domain stops it arriving).

### The staging host move (owner step 3, ACA-2790)

A WebAuthn rp id must be a suffix of every host that uses it. `staging.console.academorix.com` and
`staging.ops.academorix.com` share only `academorix.com`, which is production's rp id, so the browser offers staging
and production passkeys side by side. The fix moves staging's hosts under one suffix of its own (`*.staging.academorix.com`
with rp id `staging.academorix.com`, or all of staging on `academorix.online`). The owner picks one; production stays
`academorix.com`. When the move lands:

- every staging passkey stops working (the browser refuses a credential made for another rp id). Staging people sign in
  with their backup codes, an authenticator, the emailed code or the recovery request, then enrol a passkey again;
- staging's passkey rows are cleared, with a notice to staging operators first. No production passkey is touched;
- the trusted origins, the cookie row, the Ops claim host and the mobile `webcredentials:` row above change to the new
  hosts in the same change, and the tests above pin them.

## Desktop sign-in through the browser (ACA-2854, server half; the Electron app is ACA-1201)

The Electron staging build showed the owner "wrong password": desktop sign-in was not built in it, and its
in-window form posted to `/auth/sign-in/email` from `app://console`, an origin no environment trusts. The app signs
in through the system browser instead (`desktop-sign-in.ts`, backlog 3D.4, ADR 0013); the Electron client half
(`auth.open_browser`, the `auth:code` event, the keychain) is wave w0d (apps/desktop README "The auth seam").

1. The app makes a PKCE verifier and a `state` (memory only) and opens the console's
   `/desktop/authorize?state=…&code_challenge=…&code_challenge_method=S256` in the browser.
2. The person signs in there the normal way and presses Continue. The page calls `POST /identity/desktop/authorize`
   (cookie session, console `Origin`, `codeChallengeMethod: "S256"`) and gets a one-time code (60 s, single use,
   hashes only) plus `redirectUri`, this environment's callback, which it opens with `?code=…&state=…`.
3. The app checks the state and calls `POST /identity/desktop/exchange` with the code, the verifier, the state and
   its own callback address, and gets a session token of its own for the OS keychain.

| Environment | Callback the code is bound to | Flag `identity.desktopBrowserSignIn` |
| --- | --- | --- |
| local, `encore test` | `academorix-staging://auth/callback` (staging's app, apps/desktop "App identity") | on |
| staging, staging-aws, previews | `academorix-staging://auth/callback` | on |
| production | `academorix://auth/callback` | **off** until ACA-761 (signing) and the cutover |

### Threat model

Assets: a member's session (the app's token is a full bearer session), the one-time code, the PKCE verifier and
state. In scope: another program on the computer that registers or watches the app's URL scheme; a web page (any
site, an academy website, another academy's host) that tries to mint a code with the member's cookie; an app of the
other environment (a production app pointed at a staging code, and the reverse); a replayed or guessed code; an
operator account; a support session; the app's own window posting the sign-in form. Out of scope: malware with the
member's OS account (it can read the keychain), a compromised browser.

| Threat | What stops it | Test |
| --- | --- | --- |
| A program claims the callback link | The link carries a code, never a token; the code is useless without the verifier and the state, which never leave the app | desktop-sign-in.test.ts "a wrong verifier / state is refused and burns the code" |
| A form or `text/plain` body on the typed routes | JSON only: any other named `Content-Type` is refused by the handler after the flag (the mint mints nothing, the exchange spends nothing) | desktop-sign-in-electron.test.ts "the typed routes take a JSON body only", desktop-sign-in-rule.test.ts |
| A downgraded challenge (`plain`) | `codeChallengeMethod`, when sent, must be `S256`; the exchange always hashes the verifier, so a challenge equal to the verifier never matches | desktop-sign-in-electron.test.ts "PKCE is S256 only" |
| PKCE mismatch, code reuse, two exchanges at once | The first statement burns the code (`UPDATE … used_at IS NULL … RETURNING`); every refusal is one answer | both files |
| An app of another environment | Every code is bound to its environment's callback; a mint naming another address is `invalid_argument`; an exchange naming another is refused and burns the code; a production database never holds a staging code | desktop-sign-in-electron.test.ts "the callback is this environment's app" |
| A web page mints with the member's cookie | `Origin` must be this environment's console, one of the member's own workspace hosts, or a verified custom domain of the active academy; a cross-site form carries its own Origin | desktop-sign-in.test.ts "the page that asks must be a console page" |
| An app's own token used to mint another app | Decided from the session rows (`client`, the chain's user agent), never from how the credential is carried | desktop-sign-in.test.ts "who may mint" |
| An old or factor-less sign-in | Within 24 h and the academy's session lifetime; a two-step account must have proved an app factor in that window | desktop-sign-in.test.ts |
| Operators, support sessions | Refused at the mint and again at the exchange (roster asked directly; unreachable = no) | desktop-sign-in.test.ts |
| The app's window posts the form itself | `desktopWindowGuardPlugin` (Better Auth `onRequest`, before any body is read): a request with no credential gets 403 `SIGN_IN_WITH_BROWSER`, mapped by `@academorix/identity` to `use_browser`, never `invalid_credentials`. A request already signed in with `Authorization: Bearer` and no cookie (the installed Tauri console and the Electron app revoking sessions, managing two-factor and passkeys, signing out) passes to Better Auth as before; Better Auth's sign-in, sign-up, magic-link and email-code routes still check its `Origin` themselves and refuse a desktop window | desktop-sign-in-electron.test.ts, desktop-sign-in-rule.test.ts, identity client.test.ts |
| Something goes wrong in production before signing | The platform flag: off or unreadable, the mint and the exchange answer `not_found` as if they did not exist; sign-out never waits for it | desktop-sign-in-electron.test.ts "kill switch" |

Every refusal is value-free: the exchange's is one answer for an unknown, expired, used, mismatched or
wrong-environment code; the flag's is `not_found` for off and unreadable alike. Nothing logs a code, a challenge, a
verifier, a state, a callback or a token.

### What each route parses (auth-read rule, 24 Nov)

| Route | Methods | Parsed by | Content types | Counted or refused |
| --- | --- | --- | --- | --- |
| `POST /identity/desktop/authorize` | POST (declared POST only) | Encore's typed decoder, then the handler | JSON only (`desktopBodyTypeAllowed`): a request that names any other `Content-Type` (`application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain`, an empty value, two values) is refused by the handler right after the flag, `invalid_argument` like a malformed request, whatever Encore made of the body; no header means no body type to judge, and the field checks refuse an empty request | Refused before anything is read (non-JSON), or counted per member (`DESKTOP_AUTHORIZE_LIMIT`) after the origin, operator and request checks; a refused request mints nothing. A cross-site simple request (form or `text/plain`) is refused for its body type and again for its foreign `Origin` |
| `POST /identity/desktop/exchange` | POST (declared POST only) | Encore's typed decoder, then the handler | JSON only, as above: any other named `Content-Type` gets the exchange's one refusal before the code is looked at, so it spends nothing | Counted per network (`DESKTOP_EXCHANGE_LIMIT`) as the handler's first step, whatever the body and whatever the flag; then the flag, then the body type |
| `POST /identity/desktop/sign-out` | POST only | Encore | JSON (empty body) | Bearer of a desktop session only |
| `/auth/*` from a desktop window, no credential | every unsafe method (POST, PUT, PATCH, DELETE …) | not parsed: `desktopWindowGuardPlugin` answers in `onRequest`, before routing and body parsing (it reads the method, `Origin`, whether a `Cookie` is sent and the `Authorization` scheme) | JSON, `application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain`, none: all refused alike | Refused (403 `SIGN_IN_WITH_BROWSER`); a cookie without a bearer, or a bearer sent with a cookie, counts as no credential; GET, HEAD and OPTIONS go on to Better Auth unchanged |
| `/auth/*` from a desktop window, `Authorization: Bearer <token>` and no cookie | every method | Better Auth, as before ACA-2854 | as Better Auth parses them | Passed to Better Auth unchanged: it checks the origin only on its sign-in, sign-up, magic-link and email-code routes (refused there, 403, never a wrong password) |

The typed routes are not Better Auth routes, so Better Auth parses nothing on them; their guards and limiters sit
in the handler, after Encore's decoding, so no body shape skips them, and the body-type refusal makes the answer the
same whether or not Encore's runtime would have decoded a form or text body (desktop-sign-in-rule.test.ts and
desktop-sign-in-electron.test.ts "the typed routes take a JSON body only"; switched off, every body type answers
`not_found`). The `/auth/*` refusal is tested through the
real `auth.handler` for every content type above and every unsafe method, and so is the pass of a bearer-signed
app (`/revoke-other-sessions`, `/two-factor/enable` from `tauri://localhost`, `http://tauri.localhost` and
`app://console`). The staging check sends a form-encoded and a `text/plain` POST to both typed routes, to see
the handler's refusal through the deployed runtime.

### Following the flow to where the user lands

- The console page opens the callback with `window.location.assign` (and a button as the fallback); no form is
  posted, so CSP `form-action` does not apply. The browser asks before it hands the link to the app.
- A signed-out browser goes to sign-in and comes back to exactly `/desktop/authorize?state=…&code_challenge=…&
  code_challenge_method=S256` (`DESKTOP_AUTHORIZE_NEXT`, the only query `safeNext` accepts there), across the
  `auth.` host on production; the console host's cookie session is the one the mint reads (staging's cookie is
  host-only).
- The exchange is called by the app's main process (no `Origin`, no cookie); the token goes to the keychain.
- The installed Tauri app names no callback at the exchange and keeps working; the Electron app always names it.
- One Playwright run on staging (outside the box) goes through the whole redirect: console sign-in, Continue, the
  `academorix-staging://` hand-off, the exchange.

## Removing someone ends their access (ACA-2773)

Before this, removing a staff member dropped their grants on the next request but left their membership `active`
(so `switchTenant` still let them in with no grants), their sessions lived on, and the API keys they had made came
back to life if they were ever given access again. SCIM and single sign-on deprovisioning took the role away but
ended no session, and nobody could leave an academy themself.

One removal, three ways in (`academy-removal.ts`, rules in `academy-removal-rule.ts`):

| Way in | Who | Cause | Gate |
| --- | --- | --- | --- |
| `POST /identity/academy/members/:userId/remove` | an owner or admin: `iam.grants.manage` on the academy root, a second factor proved in the last few minutes; only an owner removes an owner; never yourself | `removed` | flag `identity.academyRemoval` |
| `POST /identity/academy/leave` | the member, for the academy their session is in; a fresh second factor; refused for the academy's only owner | `left` | flag `identity.academyRemoval` |
| tenancy `syncOne` → `endAcademyAccess` | an organization took away the person's only way in (no grant the academy gave directly is left, `syncOrganizationGrant.remaining = 0`): its owner or admin changed or removed them, the academy left it, or its directory did (SCIM `active:false`, SCIM DELETE, the last mapped single sign-on group removed) | `removed` or `deprovisioned` | none: this is the security fix |

Every way runs the same steps, each a no-op the second time (a retry heals a half-done removal):

1. **Membership** `removed` (or `left`), with `ended_at`, `ended_by`, `end_cause` (migration 47) and `ended_via`
   (`academy` for the two user-facing ways, `organization` for tenancy's; migration 48). Every membership
   read filters `status = 'active'`, so from this statement on: the authHandler gives the person no tenant there
   (cookie, bearer, JWT, `X-Tenant-Hint` alike), `switchTenant` answers not_found, and their API keys are refused
   (a key whose creator is no longer an active member is dead). An invite accepted later makes the row active again
   with the four columns cleared.
2. **Grants and invites** (iam `endMemberAccess`): every live grant in the academy, whatever gave it, and every
   pending staff invite to their address or sent by them; each audited (`grant.revoked`, `staff_invite.revoked`)
   and published (`grant-changed`).
3. **Sessions** (`planSessions`): a session whose academy it was ends, or moves to the person's default academy
   (their oldest active membership) when they still belong to one; a support session and one bound to that
   academy's host always end. Sessions in other academies are left alone. A deprovisioned person's sessions bound
   to the organization's or authority's own host end too (`sso.ts` `endRealmSessions`).
4. **API keys** they made in the academy are revoked (`api_key.revoked`, reason "creator no longer has access");
   the academy's owners get one in-app and email notice (`account.access_changed`: a count, no name, no key).
5. **Audit and security event**: `academy_member.removed` / `.left` / `.deprovisioned` (the user id only) and
   `academy_access.ended` (the cause and counts).

**The academy's removal stands against the organization** (fix round 1, D2). An organization's sync (every single
sign-on sign-in with a role, every SCIM recompute, an organization owner changing a role or reach) calls
`addMembership` with `organization: true`. A membership the academy ended itself (`ended_via = 'academy'`: removed
by its owner or admin, or the person left) then stays ended and untouched, the organization's grant there is taken
away rather than given, and the organization sees the academy skipped with the reason. Only the academy brings the
person back (an invite). A membership the organization ended (`ended_via = 'organization'`) is the organization's to
give back: the directory putting the person back in a mapped group makes it active again.

**One at a time per academy** (D3). "Remove from academy" and "Leave this academy" read the owners, judge the owner
rules and end the access while holding a transaction-scoped advisory lock keyed by the academy
(`underAcademyRemovalLock`, identity's database; released on commit, rollback or a dropped connection). Two owners
leaving, or removing each other, at the same moment are taken one after the other, and the second is judged on the
owners the first left: the academy always keeps an owner.

**One spelling of an id** (D1). Public ids decode without regard to letter case, so the target id from the path is
put in its one spelling (`canonicalUserId`) before it is compared with the caller or the owners, used as the
idempotency operation or passed on; iam's half publishes the canonical id too.

There are no console screens yet: "Leave this academy" and the removal confirm are design-first (ACA-2786); the
flag stays off in production until they exist. The directory path does not wait for them.

### Threat model

Assets: an academy's data and money behind a removed person's leftovers (a live session, a JWT, a switch back in,
an API key, a pending invite, a grant), the academy itself (its last owner), and the removal endpoints. In scope: a
removed or deprovisioned person, an admin trying to remove an owner, a member of another academy naming this
academy's people, a stolen session without the second factor, a support session, an API key, a retried or replayed
request. Out of scope: an attacker who holds the person's second factor and the owner's session.

| Threat | What stops it | Test |
| --- | --- | --- |
| A removed person's live session, JWT or tab hint still reaches the academy | The membership is `removed` first; every request re-checks it (no cache); the session ends or moves away | academy-removal.test.ts "ends the membership …", "moves the session …" |
| They switch back in | `switchTenant` reads `membershipOf` (active only): not_found | academy-removal.test.ts |
| Their API key keeps working, or comes back when they are re-granted | Dead at once (creator not an active member), revoked for good in step 4 | academy-removal.test.ts |
| A pending invite brings them (or their other address) back | Pending invites to their address and sent by them are revoked | academy-removal.test.ts, member-access-end.test.ts |
| A directory leaver keeps a session | The cascade runs inside the SCIM / single sign-on request, synchronously: the next request is refused (under 5 s, measured) | academy-removal.test.ts "deprovisioning …" |
| A directory change takes away access the academy gave directly | Only when `remaining = 0`; a direct grant keeps the membership | academy-removal.test.ts "keeps a person …" |
| An admin removes the owner, or the last owner goes | Only an owner removes an owner; the only owner can't leave | academy-removal-rule.test.ts, academy-removal.test.ts |
| The owner's id in capitals slips past the owner and self rules (D1) | The target id is put in its one spelling before any comparison, idempotency key or call | academy-removal-rule.test.ts "canonicalUserId", academy-removal.test.ts "compares ids in their one spelling" |
| A removed or departed person comes back by signing in through their organization, a SCIM update or an organization role change (D2) | `ended_via = 'academy'`: an organization's sync leaves the membership ended and takes its grant away; only an academy invite brings them back | academy-removal-rule.test.ts "heldByAcademy", academy-removal.test.ts "survives the organization's sync", "stays left" |
| Two owners leave, or remove each other, at once and the academy has no owner (D3) | The owner read, the rule and the removal run under one advisory lock per academy | academy-removal.test.ts "both leave at once", "removing each other at once" |
| A stolen session removes people, or a support session or key does | A second factor proved in the last few minutes (never inside a support session); identity mounts `humanOnly` (no API key) | academy-removal.test.ts "needs a fresh second factor …" |
| Another academy's member is removed (tenant isolation) | Tenant and actor from AuthData; the target is read through the academy's RLS: not_found, nothing changes there; iam's half is bound to the same academy | academy-removal.test.ts "answers not_found …", member-access-end.test.ts |
| Something goes wrong in production | The flag: off or unreadable, both endpoints answer not_found | academy-removal.test.ts "kill switch" |

Every refusal is value-free: one not_found for "not a member here", "no such person" and "switched off".

### What each route parses (auth-read rule, 24 Nov)

| Route | Methods | Parsed by | Content types | Counted or refused |
| --- | --- | --- | --- | --- |
| `POST /identity/academy/members/:userId/remove` | POST only | Encore's typed decoder; the id is a path parameter | JSON (an empty body); any other body is decided by Encore before the handler | Refused without a session in the academy, the permission, a fresh factor or an `Idempotency-Key`, in that order |
| `POST /identity/academy/leave` | POST only | Encore's typed decoder | JSON (an empty body) | The same, without the permission |
| `/scim/v2/Users/:id` PATCH, PUT, DELETE and `/scim/v2/Groups/:id` PATCH, DELETE | as declared in `scim.ts` (`api.raw`) | `scim.ts` `readJson`: the body is read as UTF-8 and parsed as JSON whatever the `Content-Type` (`application/scim+json`, `application/json` or none); anything else is `400 invalidSyntax` | as said | The bearer token is checked before the body is read; the removal runs only after a successful parse |

Neither typed route is a Better Auth route and neither redirects: nothing lands anywhere but the console page that
called it, so CSP `form-action` and cross-host cookies are not involved. No Playwright run is needed for them; the
console screens, when they exist, get one.

## A realm's sign-in rules hold on every host (ACA-2778)

Before this, the authHandler judged a session against a realm's sign-in policy only when the session
was made on that realm's own host (`realmVerdictOf`). A member of an academy that signs in through
single sign-on only could sign in with a password on the platform host and switch into the academy.

Now the realm **in use** judges every request and every switch, whatever host the session came from
(`realm-entry-rule.ts`, pure; `realm-entry.ts`, the reads and records):

| Realm | What judges the session | When |
| --- | --- | --- |
| Academy | its opted-in policy (`security.signIn.*`): ways in, required ways in, absolute and idle lifetime, second factor, step-up window; before opting in, only its own `security.session.maxAgeHours` | it is the active academy (the session's, or a tab's `X-Tenant-Hint`) |
| Organization | r5's "single sign-on only" (`org-sso-rule.ts`), re-judged from the session's recorded way in | the active academy belongs to it, the session is bound to its host, or the request is to its endpoints (tenancy `org-sign-in-gate.ts`) |
| Authority | its policy, on its own host only (unchanged: only a session bound to an authority's host is an official's) | every request of such a session |

- **Refused, not silent.** The request gets no academy access (no tenant, grants or scope; personal
  endpoints still answer) and `AuthData.realmSignInRequired` names the realm. `GET /identity/me`
  returns it as `realmSignIn` (with the academy's slug), and the console sends the person to that
  realm's existing sign-in (`/sign-in?workspace=<slug>`; an organization's members reach its single
  sign-on from the email step). `POST /identity/switch-tenant` refuses before the session moves
  (`failed_precondition`, `identity_realm_sign_in_required`). Each refusal is recorded once per
  session and realm every ten minutes (`session.realm_sign_in_required`, ids and the reason only).
- **Each realm only while it is in use.** An academy's shorter lifetime no longer ends the session
  in the person's other academies (`sessionTooOld` keeps only the platform lifetime); a strict
  organization never reaches an academy outside it.
- **Break-glass.** An academy owner's passkey enters an academy whose policy refuses it only because
  the academy signs in through single sign-on; an organization owner's passkey keeps working as r5
  allows. Each is recorded once per session before the request goes on (`sign_in.break_glass`, with
  a value-free session tag; an academy audit line `academy.break_glass_entry`; for an organization,
  r5's audit line and the owners' alert). If the record can't be written the request is refused.
- **Derived sessions** (console hand-off, desktop exchange; realm hosts already did) carry the
  parent's `signInMethod` and `providerMfa`, so they are judged by the sign-in they came from.
- **Not judged:** Impersonation Sessions (the operator's sign-in is not the member's; support access
  has its own grant) and API keys (the academy's own credential). A key acts as its creator, so
  every organization endpoint refuses it outright (`api_key_not_allowed`: tenancy's organization
  guards `membership` / `requireOrgPermission` / `orgRole`, identity's `humanOnly`): a key never
  reaches an organization's sign-in rule, hosts, members or academies.
- **Failure.** Academy policy reads never throw (last known values or the older settings). The
  organization read is cached 30 s per person and way in; while tenancy can't answer, the value read
  in the last hour applies, past that the request is refused, never let through.

Threat model: a password (or email-link, social, phone) session made on the platform host, a tab's
academy hint, a switch, a JWT minted from such a session, a desktop or console hand-off session, or a
session made before a realm tightened its rules, reaching an academy or organization that requires
single sign-on (or a second factor, or a shorter lifetime); a strict realm's rules leaking into the
person's unrelated academies; break-glass used without a record. Parsed routes: no new route; the
switch is JSON only (`POST /identity/switch-tenant`), and the authHandler reads the same credentials
as before (cookie, bearer session, JWT, API key).

Residual: a session bound to an academy's own host is judged by the host policy (`realmVerdictOf`)
as before, which offers no break-glass there; the owner uses the platform host. The mobile app gets
the same server answers (no academy access, the switch refusal); taking a mobile session to an
academy's single sign-on waits for mobile single sign-on (ACA-2780).

## Staff second-step reset (ACA-2767)

A coach or front-desk member who loses their phone asks an owner or admin of their academy, not Academorix
support: Staff detail, Security, "Reset second step". Server and permission now; the console drawer waits for its
board (ACA-2786 item 2). Behind the platform flag `identity.staffFactorReset` (on in development and staging, off in
production until the drawer and its staging run; a kept kill switch afterwards).

- **Endpoint.** `POST /identity/staff/:userId/second-step/reset` with `{ reason }` and an `Idempotency-Key`
  (`staff-factor-reset.ts`; rules in `staff-factor-reset-rule.ts`). The academy is the session's active one, never a
  parameter. The client hook is `useResetStaffSecondStep` (`@academorix/api/react`).
- **Who.** `staff.security.reset` at the academy's root, held through the owner or admin role over the WHOLE academy
  (a branch-scoped admin is refused). It is role-only (`@academorix/iam` `role-only.ts`): never in a custom role,
  never a single grant, never reached by an API key; identity is `humanOnly` too, and a job's read-only AuthData is
  refused. Never inside a support session.
- **Confirm.** A fresh authenticator code, backup code or passkey of the caller's own
  (`requireFreshStrongSecondFactor`); the code emailed to the caller's address never counts. Plus a typed reason (5
  to 500 characters, no hidden or bidirectional characters), kept in the audit log only.
- **What it does, in one transaction.** The member's passkeys, authenticator, backup codes and wrong-code lockout go,
  two-step is switched off and every session of the account ends (the core of the operator reset,
  `resetOperatorFactorIn`); the membership gets `factor_reset_at`, `factor_reset_by` and
  `factor_reset_enrol_until` = now + 7 days (migration 49); `member_factor_reset.done` (ids and counts) is written in
  the same transaction. After the commit: the audit line `member.factor_reset` (actor, member, reason, counts) and
  one "factor removed" email per kind to the member, in their language.
- **The member's next sign-in.** While the account has no factor and the window is open, set-up is the server's
  answer, with or without an academy factor policy and whatever its grace period says: `GET /identity/me/security`
  answers `requirement: "required"`, `enrolmentDue: true` and `resetSetupUntil`, and the auth handler removes the
  member's academy grants (`factorEnrolmentDue`, factor-enforcement.ts) exactly as for an overdue policy. So every
  app lands on set-up (the console's `FactorGate`, the mobile app's `/security/required`) and no academy endpoint
  answers until a new passkey or authenticator app (with new backup codes) is set up. After the window, the
  academy's own policy alone decides again.
  Members may always enrol (`enrolmentDecision`), so there is no enrolment deadlock.
- **Refused**, each one value-free answer and a `member_factor_reset.refused` event with its word only: yourself;
  an owner's factors by an admin (only another owner); the academy's only owner (Ops support recovery, ACA-2707);
  an account used beyond this academy, as one word whatever the reason (a membership of any other academy, the Ops
  roster, an Oversight official, or a roster that can't be read: Ops support with a second approver); nothing to
  remove; no fresh factor; no reason. Someone who is not staff of the caller's active academy, or no such account,
  is `identity_staff_member_not_found`, and nothing about them is recorded against the academy: an admin of academy
  A learns nothing about a member of B. Because an account in another academy is refused, other academies are never
  touched and have nothing to be told.

### Threat model

In model: an insider without the owner / admin role, a branch-scoped admin or a custom role; a stolen owner / admin
session without a fresh factor, or with only the caller's mailbox; an operator in a support session; an API key or
a job's AuthData; an admin removing an owner's factors; anyone removing the sole owner's; an admin of A reaching a
member of B or learning about their other academies, factors or operator status; a reset that spills beyond the
academy (another academy, Ops, Oversight); a replayed or doubled request; a session that outlives the reset. Out of
model: a hostile database administrator, the owner's compromised device, two colluding owners, and an access JWT
minted before the reset (it lives to its own short expiry; ACA-2783 adds refresh-token revocation).

### What the route parses (auth-read rule, 24 Nov)

| Route | Methods | Parsed by | Content types | Counted or refused |
| --- | --- | --- | --- | --- |
| `POST /identity/staff/:userId/second-step/reset` | POST (declared POST only) | Encore's typed decoder, before the handler | JSON; any other body is refused by Encore or decoded into the same fields, and the handler runs every check on the decoded request | Not a Better Auth route and not a sign-in step: a signed-in owner / admin with a fresh factor only; idempotent per caller and key |

### Following the flow to where the user lands

No redirect and no form post: the console calls the typed endpoint with the session it already has. The member's
sessions are deleted in the reset's transaction, so their next request on any device answers unauthenticated and
they sign in again (password, sign-in link or code) and land on Sign-in and security. No Playwright run is needed
for the reset itself; the set-up after it is the existing enrolment flow.

## Member self-serve recovery (ACA-2768)

A member who has lost every second factor (passkey, authenticator app and backup codes) gets back in by
themself, after a wait. Operators never use this path (they recover in Ops, ACA-2707), nor do Oversight officials
(their authority's admin or single sign-on). Behind the platform flag `identity.memberRecovery`: on in development
only, OFF in staging and production until the cancel page every "This wasn't me" link opens (`/recover/cancel#t=…`)
and the waiting page exist (design-first, ACA-2786 item 2). Without that page the links would be dead, and staging
holds real pilot accounts, so the entry stays dark there too; staging (with its Playwright run) and then production
follow once it lands, and the flag stays as a kill switch. Code: `member-recovery.ts`, the devices' notice in
`member-recovery-notice.ts`, rules and threat model in `member-recovery-rule.ts`, migration 50.

- **Entry.** "Can't use any of these?" on the console's second step, and "I lost my phone or passkey" on "Can't
  sign in?" (board AuthRecovery), open two steps built from the sign-in's own parts (`recovery-steps.tsx`): the
  address, then the emailed code. The hooks are `useStartMemberRecovery`, `useVerifyMemberRecovery`,
  `useMemberRecoveryStatus` and `useCancelMemberRecovery` (`@academorix/api/react`). The mobile request, the
  waiting page and the cancel page are design-first (ACA-2786); their screens are not built yet.
- **Routes** (all public, `sensitive`, declared in `write-permissions.json` "public" with their reasons):
  - `POST /identity/recovery/start` `{ email, challenge, locale? }`: the SAME answer (`code_sent`) for every
    address, at the same time (`raceToFloor`), under the same limits (10 an hour per network, 3 an hour per
    address). Only an account that may recover gets a code; an operator, an official or an account without a second
    step gets one "this way isn't for this account" mail instead (at most one an hour), and an unknown address
    gets nothing. The code row keeps only a keyed hash of the code and the SHA-256 of the asking browser's
    verifier.
  - `POST /identity/recovery/verify` `{ email, code, verifier }`: the code works only with that browser's verifier
    (another browser's try isn't counted against it), five tries, ten minutes, three live codes per account. It
    opens the waiting request (or answers the one already waiting) and hands this browser a status token.
    Nothing is removed: the mailbox alone never restores a second step at once.
  - `POST /identity/recovery/status` `{ token }`: the request by that status token.
  - `POST /identity/recovery/cancel` `{ token }`: "This wasn't me", from any device and without a session. A
    waiting request is cancelled; a completed one's set-up window is closed; either way EVERY session of the
    account ends, each time the link is used.
- **The wait.** 72 hours by default and never less: `security.recovery.waitHours` (platform and academy,
  `stricterOnly: max`, 72 to 720). A member in several academies waits the longest of them. A fresh UAE PASS sign-in
  (SOP2/3) matching the identity the account had linked BEFORE the request shortens it to zero and completes it at
  once, keeping that one session (`memberRecoveryAfterSignIn`, called from Better Auth's session hook). An identity
  linked during the wait shortens nothing. Nafath shortens it the same way once its broker (ACA-2781) records a
  verified identity.
- **During the wait.** The account's address gets the request mail with "This wasn't me". The member's devices and,
  where an academy runs SMS, their verified number get `account.member_recovery_requested` in every academy they
  belong to (`member-recovery-notice.ts`): the SAME "This wasn't me" link as the mail (the notice opens it; the
  text carries it as a secure short link), and words in the member's language (fifteen) that say how to stop it
  without the email: that link, or a sign-in with their own passkey or authenticator app. The text goes every time
  (`TEXT_POLICY` "always"), not only when push can't reach them, and is never metered or held by quiet hours. Every
  such academy's owners get `staff.member_recovery_requested` (the member's id only). A sign-in that proves a
  factor stops the request (the member found their phone) and says so by mail.
- **After the wait.** The job `identity-member-recovery` (every ten minutes) re-checks the account (an operator or
  official now is refused, recorded) and, in one transaction, clears the factors, the lockout and every session
  (`resetOperatorFactorIn`) and opens a 24-hour set-up window. `GET /identity/me/security` answers `resetSetupUntil`
  and `enrolmentDue`, and the auth handler withholds academy access until a new factor is set up, exactly as after an
  academy's reset (`factorEnrolmentDue`; the later window counts). The completion mail carries a sign-in button and a
  "This wasn't me" link that closes the window and ends every session; the devices and number get
  `account.member_recovery_completed` with the same close link and an "if this wasn't you" line. A window that
  passes unused is closed by the job. Off (or an unreadable flag): nothing completes or is shortened; cancelling and stopping keep working.
- **Recorded.** `member_recovery.code_sent`, `.requested`, `.shortened`, `.cancelled`, `.stopped`, `.completed`,
  `.closed` and `.refused` (ids, counts and words; never an address, code or token), and one email per step.

### Threat model

In model: whoever holds or phishes the mailbox, or nobody at all, removing a second step at once or before the wait
(the case that matters most: the mail and its link are then in their hands, so the devices' and number's notices
carry the link themselves and never send the member back to the email);
the wait shortened by an academy, a setting out of range, an identity linked after the request or an SOP1 one; the
real member not told, or unable to stop it from another device; the code used from another browser or guessed;
operators and officials using this path; account enumeration from the start step (answer, timing, limits); a status
or cancel token guessed or replayed; the feature on with no switch, or on where its link's page doesn't exist
(staging stays off until it does). The notices' link is a credential for one request: it travels in the member's own
inbox row, push payload and text (a secure short link that lapses a day after the wait or set-up window), never in a
log, a security event, an audit row or analytics. Out of model: a hostile database administrator;
a member's device compromised together with the mailbox and the phone that receives the notices; an access JWT minted
before the clearing (it lives to its own short expiry; ACA-2783).

### What the routes parse (auth-read rule, 24 Nov)

| Route | Methods | Parsed by | Content types | Counted or refused |
| --- | --- | --- | --- | --- |
| `POST /identity/recovery/start` | POST only | Encore's typed decoder, before the handler | JSON; any other body is refused by Encore or decoded into the same fields, and the handler validates every field | Not a Better Auth route: counted by the handler's own limits (network and address) whatever decoded the body; one answer for every address |
| `POST /identity/recovery/verify` | POST only | Encore's typed decoder | JSON (as above) | Counted per network; five tries per code row; refusals all one word at the same time |
| `POST /identity/recovery/status` | POST only | Encore's typed decoder | JSON (as above) | Counted per network; reads only |
| `POST /identity/recovery/cancel` | POST only | Encore's typed decoder | JSON (as above) | Counted per network; idempotent; a POST, so a mail scanner fetching the emailed link ends nothing |

### Following the flow to where the user lands

No redirect and no form post: the console calls the typed endpoints from the sign-in page and lands back on its first
step with one neutral line saying when the second step can be removed. The emailed "This wasn't me" link opens
`/recover/cancel#t=…` on the sign-in host (the token in the fragment, never sent to a server by the browser); the
devices' notice opens the same path (`memberRecoveryNoticeLink`) and the text's secure short link resolves to the
same URL. That page posts the token and is design-first (ACA-2786), as is the waiting page: the flag stays off
outside development until both exist. After completion the member signs in as
usual (password, sign-in link or code) and lands on set-up. One Playwright run on staging (outside the box) covers the
console steps and, once its page exists, the cancel link.

## Session tokens hardened (ACA-2783)

The phone app (and the Electron desktop app in its wave, below) no longer rides one long-lived session token. After a
sign-in it trades the session token for a ten-minute access JWT and a single-use refresh token, and rotates the pair
as it goes. A member's own session also ends when idle. Rules and the threat model: `refresh-token-rule.ts`; the
store: `refresh-token-store.ts`; the routes: `refresh-tokens.ts`; the idle gate: `session-idle.ts`; the /auth/* stand-in:
`auth-translate.ts`; the client: `@academorix/identity` `rotatingBearer`. Device-key binding (DPoP-style) is not in this
piece (the CTO's call).

- **Start.** `POST /identity/tokens/start`, the app's own session token as the bearer. Only a session our app marked
  as its own (`session.client` = `mobile` / `desktop`), never a browser cookie, a support or realm-host session, an
  access JWT or an API key. It answers `{ accessToken, accessExpiresAt, refreshToken, refreshExpiresAt }` and makes the
  session **refresh-bound** (migration 51, `session.refreshBound`): from then on its session token is refused as a
  bearer, as a cookie (its signed value is a valid cookie) and on every /auth/* route, where the gate judges the
  session Better Auth itself resolves from the request (`session-idle.ts`), so no cookie or bearer shape (a decoy
  cookie, a duplicate, a quoted value, an odd bearer) reads one session at the gate and another at the route. Behind the platform flag
  `identity.refreshRotation` (on in development and staging, off in production until the phone app that uses it ships
  and passes its staging run; a kept kill switch): off or unreadable, the start answers
  `identity_refresh_not_available` and the app keeps its session token.
- **Refresh.** `POST /identity/tokens/refresh` `{ refreshToken }` (public: the token is the credential). Single use:
  the token is spent under the family's row lock and the next one is issued (`generation + 1`). Every refusal is one
  answer, `identity_session_ended` (unknown, spent, expired, idle, ended). A mint failure spends nothing
  (`identity_refresh_try_again`, 409). Refresh and revoke never wait for the flag: switching it off signs nobody out.
- **Reuse.** A spent token presented again (by the thief or the app) ends the whole family and its session at once,
  records `session.refresh_reused` (client word and generation only) and sends the new-sign-in email under the
  reuse's own key (`reuseAlertDedupe`: family and generation), so the mail provider never drops it as a repeat of
  that day's new-device email for the same session. Two refreshes
  racing with one token are a reuse (fail closed): the client keeps one refresh in flight.
- **Access JWT.** Better Auth's jwt plugin, ten minutes for everyone (`expirationTime`). One minted for a bound session
  carries `rot: true`; the authHandler then checks its family is live (cached 30 s per session,
  `familyLiveForSession`), so a family that ends takes its access tokens with it within 30 s. `/auth/token` is refused
  for a bound session and for every translated request: an access JWT never mints another.
- **/auth/* routes.** The app holds no session token, so its access JWT stands in: api.ts finds the live family's
  session (`translatedSessionOf`) and hands Better Auth the same request with that session's token, server-side
  (`auth-translate.ts`). The answer's `set-auth-token` and session cookies are stripped. A session Better Auth
  re-issues (turning a factor on does) carries the family only when it is the same person's and was made by that
  request; anything else is deleted at once.
- **Ends.** `POST /identity/tokens/revoke` `{ refreshToken }` (the app's sign-out) ends the family and its session.
  Every other way a session ends (sign out, "sign out everywhere", a password change that signs other devices out, a
  recovery or reset, an expired session, an erase) ends its families through migration 51's delete trigger
  (`session_ended`), so no family outlives its session.
- **Idle expiry by realm.** Members: 24 hours without a request on the web and in the desktop app, 14 days on the
  phone, never longer than the strictest academy session lifetime (`security.session.maxAgeHours`), judged at every
  credential that comes in (the authHandler and the /auth/* mount) and, for a family, at its refresh; an idle session
  is deleted and `session.ended_by_policy` (`reason: idle`) recorded. Operators keep 30 minutes idle and 12 hours
  absolute (`operator-session.ts`); officials follow their authority's policy (`realm-policy.ts`); a support session
  ends with its grant. The web part is behind `identity.sessionIdleExpiry` (on in development and staging, off in
  production until its staging run); a family's idle window always applies.
- **Older apps.** An app that only knows the session token never starts a family: its session stays unbound and works
  exactly as before (raw bearer, `/auth/token` mints, JWTs) until it ends, then the app's next call answers 401 and it
  signs in again.
- **Desktop (CTO ruling, 29 Nov).** The installed Tauri console gets no change: it is frozen and ships as it is, on its
  keychain session token (an unbound session, like an older app; the desktop idle window applies). The Electron app's
  half is its own wave right after w0d (ACA-2854, sign-in through the system browser), on the desktop app, with its
  own adversarial verify: `rotatingBearer` runs in the main process (one owner, so one refresh in flight for every
  window), the keychain entry holds `rt1:<refresh token>` through the set_token latch, `auth.get_token` answers the
  access JWT (which /auth/* translates), and sign-out revokes the family before the existing end-session flow. The
  server already takes `client = desktop` sessions; this piece lands on the server and phone halves.

### Threat model

In model: a refresh token copied off the device; a stolen access JWT; a copy of a bound session's token (as a bearer
or a cookie); a browser, support, realm-host session or API key trying to start a family; two refreshes racing; an
idle device picked up weeks later; an oracle on which refusal it was; a client-supplied tenant; a translated request
that tries to mint, to read the session token back, or to carry a family onto someone else's session. Accepted: a
thief with a stolen refresh token can end the family on purpose (that signs the person out). Out of model: a
compromised device that reads the token as it is written (device-key binding), a hostile database administrator, and
Oversight mobile (no real sign-in yet, ACA-1325: a realm session can't start a family).

### What each route parses (auth-read rule, 24 Nov)

| Route | Methods | Parsed by | Content types | Counted or refused |
| --- | --- | --- | --- | --- |
| `POST /identity/tokens/start` | POST | Encore's typed decoder | no body read | per account (10/min); a bearer app session only |
| `POST /identity/tokens/refresh` | POST | Encore's typed decoder | JSON; anything else is refused by Encore or decoded into the one field | per network (120/min); value-free refusal |
| `POST /identity/tokens/revoke` | POST | Encore's typed decoder | JSON, as above | per network (30/min); always ok |
| `/auth/*` with a rotated access JWT | every method Better Auth serves | Better Auth itself (the request is handed over whole, `auth-translate.ts`) | JSON and `application/x-www-form-urlencoded` exactly as Better Auth parses them (tested through the real `auth.handler`); body capped at 256 KiB | `/token` refused (403); Better Auth's own limits apply as before |
| `/auth/*` with a session token or cookie | every method | Better Auth's own session read (`auth.api.getSession` on the request's `Authorization` and `Cookie`: its exact cookie name, the last duplicate, quotes stripped, its bearer plugin; cookie cache bypassed, no refresh), before the route runs; never a re-parse of the headers | the body is not read | a bound or idle session is refused (401); a session that can't be read answers 503, never a pass |

### Following the flow to where the user lands

No redirect, no form post, no cookie on a browser host: the routes are JSON calls from the installed app. The refresh
token lives in the app's secure storage in place of the session token; the access JWT in memory only. A refused
refresh clears storage and the app shows its sign-in. The older app's flow is unchanged. Mobile releases need an app
update: until the store build with `rotatingBearer` ships, every phone stays on its session token.

## Step-up everywhere (ACA-2769)

One contract for "Confirm it's you", every act that needs it behind it, the session token replaced when it proves
more, and the operator's step-up audited. The contract: `services/platform/service-kit/step-up.ts` (`requireFresh`), its pure rule
`services/platform/service-kit/step-up-rule.ts`; rotation: `session-rotation.ts` and `session-rotation-rule.ts`; the factor routes:
`member-factor-rule.ts` and `member-factor-guard.ts` (ACA-2437, landed here and made fresh).

- **`requireFresh(a, kind, { windowMinutes, enrolled })`.** `strong`: an authenticator code, a backup code or a
  passkey, never the emailed code. `standard`: any of those, or a member's emailed code; never the emailed code for an
  operator, an Oversight official or while a realm's second factor is due (for them `standard` is `strong`). The
  window is 10 minutes; a realm's `stepUpMinutes` or the act's own window may shorten it, never past an hour. Never
  inside an Impersonation Session. Refusals: `step_up_required` (confirm and retry) or, when the caller passes
  `enrolled` and the member has nothing but the mailbox for an act that needs more, `step_up_authenticator_required`.
  `requireFreshSecondFactor` / `requireFreshStrongSecondFactor` remain as names for `standard` / `strong`.
- **What asks for it.**
  - API key create and rotate (`strong`), revoke (`standard`): `api-keys.ts`.
  - Removing a passkey, turning the authenticator off, reading or re-keying it, finishing an authenticator enrolment
    from a session, changing the sign-in address: Better Auth routes judged by `member-factor-guard.ts` for every
    session the request names (cookie and Bearer), `strong` and fresh once the account has a factor; the address
    change of an account without one takes a fresh emailed code.
  - Starting an enrolment and new backup codes: `backup-codes-plugin.ts` (fresh `strong`, or the next sign-in after
    an approved operator recovery), now also judging every session the request names.
  - An account's FIRST factor (no passkey, no authenticator yet): starting the enrolment (`/two-factor/enable`, the
    passkey registration routes) and finishing it (`/two-factor/verify-totp`) take a fresh `standard` proof by the
    session (the member's emailed code counts; never in an Impersonation Session), the next sign-in after an approved
    operator recovery, or, for an operator (who never gets the emailed code), the roster's invite window. There is no
    enrolment deadlock: a member with no factor confirms with the emailed code, and a staff reset leaves the member
    with no factor, so the same way applies. (`enrolAllowed` / `firstEnrolmentProved` in `backup-code-rule.ts`,
    `memberFactorRouteDecision` in `member-factor-rule.ts`.)
  - Resetting someone else's second step: `staff-factor-reset.ts`, `operator-factor-reset-requests.ts` (`strong`).
- **The ways (one UI per platform).** The console's "Confirm it's you" is the shared second step
  (`SecondFactorPanel`): the passkey proved on this session, the authenticator code, a backup code, and the emailed
  code only for a member with neither a passkey nor an app; "Use another way" and "Can't use any of these?" (how to get
  back in: an owner or admin resets the second step, or Academorix support). The API client opens it for any request
  refused with `step_up_required` and sends that request again (`lib/step-up-prompt.ts`). Ops keeps its own (passkey,
  code, backup code; never the emailed code). The phone's step-up sheet and Oversight's passkey step-up wait for their
  boards (ACA-2786 items 3 and 4); the server half they need is here.
- **Rotation.** A step-up (any way) and an academy switch replace the session's token in the same answer: a cookie
  session gets a new HttpOnly session cookie (signed and named as Better Auth does), a bearer app gets `sessionToken`
  in the body, which the API client hands to its token store. A role given or taken (iam `grant-changed`) marks the
  member's sessions (migration 52, `session.rotateDue`); a marked session is refused everything but
  `POST /identity/me/session/rotate` (`session_rotation_due`), which the API client calls before sending the request
  again. The old token is refused at once. Never for an API key, an Impersonation Session or a refresh-bound session
  (ACA-2783: its token is already refused; the app's refresh rotates its credential). Each rotation is a
  `session.rotated` security event (the reason word). Behind `identity.sessionRotation` (on in development and staging,
  OFF in production until its staging run; a kept kill switch; in no all-on list).
- **The phone's JWT carries the proof.** The access JWT has `secondFactorAt` beside `secondFactor`, minted from the
  session row, so a phone request is judged by `requireFresh` exactly as a cookie's: a JWT minted before the step-up
  proves nothing. After a step-up the API client drops the app's cached JWT, so the next one carries the proof.
- **Audit.** A confirmed step-up is audited with the way it was proved: the academy's log when there is one, and for an
  operator's own Ops session (no academy) the operator trail (`operator.step_up`, support's `recordOperatorStepUp`).
  Every success and failure stays a `step_up.*` security event.

### Threat model

In model: a stolen session (cookie, bearer token or JWT) without the factor making an API key, removing or adding a
factor (the first one included: planting a passkey or an authenticator on an account with none, then stepping up with
it), moving the address or resetting someone's second step; a stolen session plus the mailbox doing a `strong` act or
any operator or official act; a token captured before a step-up, an academy switch or a role change riding what came
after (fixation); a cookie and a Bearer header naming two sessions in one request; a replayed challenge or code; a JWT
minted before the step-up; an unaudited operator step-up; an oracle on which factor failed. Accepted: a request in
flight with the old token when another tab rotates answers `unauthenticated` once (the next one carries the new
cookie); an answer lost on the way leaves that browser on a dead token (it signs in again). Out of model: a compromised
device that reads the new token as it arrives, a hostile database administrator.

### What each route parses (auth-read rule, 24 Nov)

| Route | Methods | Parsed by | Content types | Counted or refused |
| --- | --- | --- | --- | --- |
| `POST /identity/me/step-up`, `/step-up/passkey/verify` | POST | Encore's typed decoder | JSON | per member (5 / 15 min, shared); value-free refusals; rotation only after a success |
| `POST /identity/me/session/rotate` | POST | Encore's typed decoder | no body read | the caller's own session; refused in a support session |
| `POST /identity/switch-tenant` | POST | Encore's typed decoder | JSON | the tenant is a hint checked against the caller's memberships |
| `/auth/passkey/delete-passkey`, `/auth/two-factor/{disable,get-totp-uri,verify-totp,verify-otp}`, `/auth/change-email`, `/auth/email-otp/change-email` | POST (as Better Auth serves them) | Better Auth itself; the guard reads only the sessions (cookie and Bearer) | JSON and `application/x-www-form-urlencoded` as Better Auth parses them; the guard reads no body | `403 SECOND_FACTOR_REQUIRED` |

### Following the flow to where the user lands

No redirect and no new host: the step-up and the switch are JSON calls from the page or the app. The new session
cookie is set by the API's own host with the session cookie's own name, domain and attributes, so every console tab on
that host carries it from the next request. The desktop console (bearer) and the phone (session token) keep the new
token from the answer's body. One Playwright run on staging covers the console passkey step-up (WebAuthn), outside
the box.

## Account changes: one table (ACA-2772)

Every change to how an account is reached, and every sign-in fact worth telling, is one row in
`account-events.ts` (`ACCOUNT_EVENTS`) and is told only through `recordAccountChange`
(`account-change.ts`). The row says what the change leaves behind:

| Event | Security email | Push | Security event | Audit line (every active academy) | Operator trail | Raised in |
| --- | --- | --- | --- | --- | --- | --- |
| `password.changed` | yes (`password_changed`) | yes | `password.changed` | `account.password_changed` | yes | `security-hooks.ts` (`/change-password`), `better-auth.ts` (reset link) |
| `sign_in.password_failed` | no | no | `sign_in.password_failed` | `account.sign_in_failed` | no | `sign-in-lockout.ts` (after the answer) |
| `sign_in.locked` | yes (`sign-in-attempts`) | no | `sign_in.locked` | `account.sign_in_locked` | no | `sign-in-lockout.ts` |
| `sign_in.new_country` | yes (`new_country`) | yes | `sign_in.new_country` | `account.new_country` | yes | `sign-in-country.ts` `noteSignInCountry` |
| `totp.enabled` | yes (`totp_on`) | yes | `totp.enabled` | `account.factor_added` | yes | `backup-codes-plugin.ts` (the first code) |
| `totp.disabled` | yes (`totp_off`) | yes | `totp.disabled` | `account.factor_removed` | yes | `security-hooks.ts` (`/two-factor/disable`) |
| `passkey.added` | yes (`passkey_added`) | yes | `passkey.added` | `account.factor_added` | yes | `security-hooks.ts` |
| `passkey.removed` | yes (`passkey_removed`) | yes | `passkey.removed` | `account.factor_removed` | yes | `security-hooks.ts` |
| `backup_codes.regenerated` | yes (`backup_codes_regenerated`) | no | `backup_codes.issued` (via regenerate) | `account.backup_codes_regenerated` | yes | `backup-codes-plugin.ts` |
| `email.changed` | yes, old and new address (`email_changed`; the old one carries the 7-day undo link) | yes | `email.changed` | `account.email_changed` | yes | `email-change.ts` (the confirm, and again on the undo) |
| `api_key.created` | yes (`api_key_created`) | yes | `api_key.created` | the key's academy, by `api-keys.ts` | no | `api-keys.ts` (create, rotate) |
| `session.revoked` | yes (`session_revoked`) | no | `session.revoked` | `account.session_revoked` | yes | `security-hooks.ts` (revoke one, others, all; signing out is an event only) |
| `recovery.started` | yes (`recovery_started`) | yes | `operator_recovery.requested`, by the request | `account.recovery_started` | yes | `operator-recovery.ts` |
| `recovery.finished` | yes (`recovery_finished`) | yes | `operator_recovery.used`, in the spend's transaction | `account.recovery_finished` | yes | `backup-codes-plugin.ts` (the factor that spent it) |
| an operator's step-up | no | no | `step_up.succeeded`, by `step-up.ts` | `step_up.confirmed`, by `step-up.ts` | yes (`operator.step_up`) | `step-up.ts`, `step-up-passkey.ts` (ACA-2769) |

- **Once.** The dispatcher claims each change by a SHA-256 of (the account, the event, the change's
  own key) in `account_changes` (migration 53) before anything else: a retried Better Auth hook, a
  retried request or a second instance finds it told. The account is in the hash because a change's
  own key can be the clock alone (the lockout window, a try in it, a minute): the same key on another
  account is that account's own change and is told. The mail and the push also carry a key derived from
  the claim, so a provider retry is dropped too. Claims are swept after 30 days (the daily sign-in
  residue job) and erased with the account.
- **The email** (`account-change` template, `@academorix/emails`): the change, the time (UTC, Latin
  digits), the device label (browser and OS family, never a user agent) and the coarse place (the
  edge's country, named in the mail's language), with "This wasn't me" → recovery (Ops for an
  operator, else "Forgot password?", which signs every session out; ACA-2768's self-serve recovery
  takes the link over). In the account's language (15). Only to a verified address; an email change
  tells the old address too. No code, token, sign-in link or anyone's address: pinned by the
  template's grep test and the mailer's shape test. The look is the existing frame and parts; the
  security email family's board (ACA-2786 item 6) restyles it.
- **The push** (notifications `sendSecurityPush`): the change's line and "If this wasn't you, open
  Academorix", to the person's live devices in the academies they are an active member of, once
  per device. No inbox row, no preference, no device or place.
- **Value-free records.** Events and audit lines carry ids and the event word (and words such as
  `via`); never an address, a credential id, a code, a device or a place. A change made by an
  administrator names them; one that happened TO the account (a wrong password, the lockout) names
  the system.
- **New country.** The edge country (Cloudflare's, trusted only on a request it connected) is kept per
  account as an HMAC in `known_countries`; the first is silent, a new one is told once per country.

### Threat model

| Threat | Answer |
| --- | --- |
| A stolen session quietly adds a passkey or an authenticator, turns one off, or changes the password to keep access | every such change emails the account's address and pushes its devices, with the device and the place, and "This wasn't me" → recovery; the change is in the academies' audit and, for an operator, the operator trail |
| An attacker spams changes (or retries a hook) to flood the inbox or the audit | one claim per account and change key; a wrong password is one line per counted try (5 per 15 minutes per account, the lockout), and the lockout mail one per window |
| The email leaks something useful (a code, a link that signs in, another address) | the template takes no such prop (pinned), the grep test renders every change in 15 languages, the mailer variant carries no url or code |
| The answer's timing says whether an address has an account (wrong password) | the wrong try is told without being waited for (`raceToFloor(…, 0)`); the lockout keeps its 700 ms floor |
| A trail row is forged about another operator | `recordOperatorAccountChange` writes only a fixed word list about the roster operator named by identity, never free text; internal only |
| An academy learns about an account that isn't its member | audit lines go only to the account's active memberships (tenant isolation test) |

### What each route parses (auth-read rule, 24 Nov)

No new route: the hooks ride Better Auth's own `/change-password`, `/two-factor/disable`,
`/passkey/verify-registration`, `/passkey/delete-passkey`, `/revoke-session(s)`,
`/revoke-other-sessions`, `/two-factor/verify-totp`, `/two-factor/generate-backup-codes` and
`/sign-in/email`, after Better Auth parsed them (JSON and form bodies alike reach the same `ctx.body`),
and record only after a successful answer (`refused`). The two internal endpoints
(`notifications.sendSecurityPush`, `support.recordOperatorAccountChange`) are `expose: false`.

### Following the flow to where the user lands

The mail's links are the console's `/me/security` (Ops for an operator) and the sign-in host's
`/forgot-password`: pages that already exist on trusted origins; nothing in the mail signs anyone in.

## Change email, password and sign-in history (ACA-2771)

Server for all four; on the console's Sign-in and security page (board `Account`) the password card and
the recent sign-ins. The change-email screens and the old address's undo page wait for their boards
(ACA-2786 item 2); Staff detail's "Propose a new email" and the Ops security page wait too (ACA-2786
items 1 and 2). Behind the platform flag `identity.accountChanges` (on in development and staging, OFF
in production, never in an all-on list): off, the change-email, proposal and password endpoints answer
not_found. The undo link is never behind it, and the history is the existing endpoint.

| Route | Who | What |
| --- | --- | --- |
| `GET /identity/me/email/change` | the person | the waiting change (theirs or an academy's proposal, with the academy's name), the open undo window, whether a single sign-on manages the address |
| `POST /identity/me/email/change` `{ newEmail }` | the person, after a fresh second step | a code to the NEW address (15 minutes, 5 tries); nothing changes yet; a newer request replaces the waiting one |
| `POST /identity/me/email/confirm` `{ code }` | the person (a proposal also needs their own fresh second step here) | the address changes, verified; the previous one is held 7 days with a single-use undo link; trusted devices forgotten; links waiting for the old address dropped; other sessions marked to replace their token (ended while rotation is off); this session's token replaced in the answer; told through the table (old and new address) |
| `DELETE /identity/me/email/change` | the person | withdraw the waiting change |
| `POST /identity/email/undo` `{ token }` | no session: the previous mailbox's link | within 7 days and once: the previous address back, every session ended, trusted devices forgotten, a waiting change withdrawn; then recovery opens (a member gets a reset link at the restored address, an operator is sent to Ops recovery) |
| `POST /identity/staff/:userId/email/propose` `{ newEmail }` | an owner or admin of the whole academy (`staff.email.propose`, role-only), fresh second step | a 7-day proposal: the code to the new address, naming the academy; the staff member confirms it themselves |
| `GET` / `DELETE /identity/staff/:userId/email/proposal` | the same | this academy's waiting proposal; withdraw it |
| `POST /identity/me/password` `{ currentPassword?, newPassword, signOutOtherDevices? }` | the person: the current password, or a fresh second step for an account without one | the one password rule (breach check included); other sessions ended unless kept (default on); told through the table |
| `GET /identity/me/security/history` | the person | the last 90 days: sign-ins and refused password tries, with device label, method, country and outcome |

- **Taken addresses.** An address on another account, or held for another account's undo, answers the
  asker exactly like a free one (same body, the same 700 ms floor); no code is mailed, no code ever
  confirms it (wrong-code answer), and the other account's owner gets the `email-change-taken` mail
  (nothing of the asker). A held address is also "existing" for sign-up and refused for any new account
  (`better-auth.ts` user create hook, `signup-gate.ts`, and `identity.createUser` on both its paths, the
  one every invite, SSO sign-in and SCIM use: `identity_email_address_held`, naming nobody), so the undo
  can always put it back.
- **Single sign-on.** An address whose domain a configured single sign-on connection has verified is
  the identity provider's: the change is refused when the current OR the new address is in one
  (`identity_email_managed_by_sso`), for the person and for a proposal.
- **Better Auth's own** `/change-email` is in `disabledPaths` (404 for every body), with the email-code
  plugin's change routes (already off). `/change-password` stays and is still told (security-hooks.ts);
  the apps use `POST /identity/me/password`, which also serves passwordless accounts and signs other
  devices out by default.
- **History rows.** `sign_in_events` (migration 54) gains `method`, `country` (ISO code, a country
  only) and `outcome` (`succeeded`, `password_failed`, `locked`); a refused try has no session. Kept 90
  days (the daily sweep) and erased with the account. An academy's `audit.view` list shows its members'
  sign-ins only, never their refused tries.

### Threat model

| Threat | Answer |
| --- | --- |
| A stolen session moves the account to the attacker's address, then resets the password there | a fresh second step to ask; nothing changes until the NEW address's code is typed in the same account; the old address is told at once with a 7-day undo that puts it back, ends every session and opens recovery; the old address is held so nobody can break the undo; every session's token is replaced and trusted devices forgotten |
| Account enumeration through the new address | the taken and the free answer are the same body at the same floor; no code for a taken address; the owner is told, not the asker |
| A code reaches the wrong person | it confirms only the pending change of the account that asked, from that account's own session; it never signs anyone in; a proposal needs the staff member's own fresh second step at the confirm |
| Guessing the code or the current password | six digits, five wrong codes spend the change, ten confirms per 15 minutes per account; five password-change calls per 15 minutes per account (fail closed); the code is stored only as an HMAC with the change's id in it |
| An owner or admin sets someone's address silently | never: a proposal is only a code to the new mailbox; the staff member confirms; only owners / admins of the whole academy (role-only), an admin never an owner's |
| An admin of academy A reaches a member of B | `not_found` before anything is read about them; a withdraw touches only its own academy's proposal (tenant isolation test) |
| An address a single sign-on owns is moved away from the identity provider | refused for the current and the new address |
| The undo link is replayed, guessed or leaked into logs | single use, 7 days, 256 random bits kept only as a SHA-256, counted per network (fail closed), never logged; it signs nobody in |
| A support session, an API key or a job acts as the person | refused (`identity_not_available_in_support_session`, `identity_account_change_person_only`, the proposal's caller verdict) |
| The history leaks where someone was | the person only (their own session); a country at most, never a city or an IP; an academy's list never shows refused tries |

### What each route parses (auth-read rule, 24 Nov)

The new routes are Encore endpoints, not `/auth/*`: Encore parses a JSON body into the typed request
(and the path's `userId`); any other content type does not reach the handler as fields. Better Auth's
`/auth/change-email`, `/auth/email-otp/change-email` and `/auth/email-otp/request-email-change` answer
404 for JSON and `application/x-www-form-urlencoded` alike, through the real `auth.handler`
(email-change.test.ts). `/auth/change-password` keeps its parsing (JSON and form reach the same
`ctx.body`) and its password-policy and security hooks.

### Following the flow to where the user lands

The code mail carries no link. The previous address's mail links "This wasn't me" to the sign-in host's
`/email/undo?token=…` (the page waits for its board: until it exists the flag stays off in production);
the page POSTs the token, never a GET that acts (a mail scanner's prefetch must not undo a change). The
taken-address mail links the sign-in host's `/sign-in` and `/forgot-password`. After a member's undo the
reset link lands on the sign-in host's `/reset-password`; an operator is told to use Ops recovery. The
confirm's answer carries the new session cookie (or `sessionToken` for a bearer app).

## Trusted devices (ACA-2770)

"Don't ask again on this device" (board `AuthFactor` draws the box, `Account` the list). A trusted-device
record identity owns replaces Better Auth's own trust cookie: the person sees it, the realm policy controls it,
and it never counts for a step-up. Code: `trusted-device-rule.ts` (pure rules and the threat model),
`trusted-device-store.ts` (migration 55, `trusted_devices`), `trusted-device-policy.ts`,
`trusted-device-plugin.ts` (the sign-in route), `trusted-devices.ts` (the person's endpoints).

**Routes.**

| Route | What it does |
| --- | --- |
| `POST /auth/trusted-device/sign-in` `{ deviceToken? }` | Better Auth plugin route, called by the identity client when a password answered `twoFactorRedirect`. Inside that challenge (the signed `two_factor` cookie), a device the account trusted skips the second step: the challenge is spent, the session made (no second factor recorded), the token replaced. Otherwise `{ signedIn: false, offerDays }`: the second step is asked; `offerDays` (0, 7, 14 or 30) is how long the box may offer. No challenge: `INVALID_TWO_FACTOR_COOKIE`. Flag off: 404. |
| `POST /identity/me/trusted-devices` | Trust this device. Only from the session a sign-in with the authenticator app made (a password, then the app's code), within ten minutes, once per session; a browser gets the `__Host-` cookie (Set-Cookie), the phone app `deviceToken`. Flag off: `not_found`. |
| `GET /identity/me/trusted-devices` | The list (coarse label, kind of client, trusted, last used, until, which one is this device) and `offerDays`. Never behind the flag. |
| `DELETE /identity/me/trusted-devices/:id` | "Forget this device" (the caller's own only; another account's id forgets nothing). Never behind the flag. |
| `DELETE /identity/me/trusted-devices` | "Forget all devices". Never behind the flag. |

**The device.** The browser's token is 32 random bytes in `__Host-academorix-trusted-device-<env>` (Secure, HttpOnly,
Path=/, no Domain, SameSite=Lax: never shared with another host, unlike production's `Domain=academorix.com`
session cookie); the phone app keeps it in SecureStore (`academorix.trustedDevice`) and sends it in the body (only a
request with no Origin may; a browser's body token is ignored). The table keeps only an HMAC (keyed by the Better
Auth secret) of the token and of the one before its last use. A token is bound to its account, to the kind of client
and to the coarse device label (browser and system, from the user agent): shown by another browser, another system
or the other kind of client it is refused. Every use replaces it (compare-and-swap: of two requests showing one
token, one goes on); a copy shown after the device moved on is a reuse: the device is forgotten
(`trusted_device.reused`).

**The policy.** `security.trustedDevice.days` (off, 7, 14 or 30; 30 by default, the default ruling "members only, up
to 30 days"): the platform scope is the realm policy (Ops), an academy may only shorten it (a stricter-only `rank`
setting), and a member's shortest academy wins. `security.trustedDevice.alwaysAsk` lists roles always asked (a
stricter-only `superset`: an academy may add roles, never drop the platform's). Never for operators (the Ops roster)
or authority officials (any authority membership). All of it is read fresh when a device is trusted AND every time
one is used, so a shortened policy applies to devices trusted before; anything that can't be read (the flag, the
roster, a setting, a member's roles) refuses.

**What voids every device.** A password change (`password-change.ts`) or reset and Better Auth's own
`/change-password`; an email change or its undo (`email-change.ts`, inside its transaction); a factor reset (an owner's
or admin's staff reset, the operators' roster reset) and an approved operator recovery (`resetOperatorFactorIn`, inside
its transaction); two-step turned off; `recovery.started` / `recovery.finished`. The account-change dispatcher
(`account-change.ts`, `VOIDS_TRUSTED_DEVICES`) forgets them for every one of those events too, before its claim.

**Threat model** (HIGH; the full list T1 to T9 is in `trusted-device-rule.ts`): a copied token (bound, rotated,
reuse-detected, hashed at rest); a token alone is never a sign-in (only inside the same account's password-proved
challenge); never a step-up (the session proves no factor: every step-up, the Ops gate, a realm's "factor due" and the
operator rules still ask); never operators, officials or "always ask" roles, failing closed; shorter only; account
changes void every device; one value-free answer for every refusal (the days offered are readable only by the holder
of the account's own challenge); a fresh stolen session cannot mint devices at will (ten minutes after a sign-in with
the app, once per session, never from a backup code or a step-up, at most ten devices per account); Better Auth's own
`trustDevice` body flag is cleared before its two-factor routes run and its rows were deleted (migration 55).

**What each route parses.** `/auth/trusted-device/sign-in` is a Better Auth route: JSON and
`application/x-www-form-urlencoded` bodies reach the same checks (tested through the real auth handler for both); the
only field is `deviceToken` (≤ 128 characters, read only without an Origin). The `/identity/me/trusted-devices`
endpoints are Encore JSON endpoints; the list reads the `Cookie` header (a browser) or `X-Trusted-Device` (the app)
only to mark which row is this device.

**Where the user lands.** A trusted device signs in in place: the client continues as after any sign-in (the console
opens the workspace, the app loads `me`); no redirect, no new host. A refusal shows the second step, with the box only
while `offerDays` > 0.

**Flag.** `identity.trustedDevices` (on in development and staging, off in production until the box and the list
have passed their staging run): off, no device is trusted or used (the box is not offered; the trust and sign-in
routes answer not found); the list and "Forget" keep working.

**Tests.** `trusted-device-rule.test.ts` (pure, run), `trusted-devices.test.ts` (Encore, written: the acceptance tests
and the refusal paths, isolation between accounts, replay and reuse, both content types through the real handler),
`services/platform/settings/src/modules/settings/__tests__/definitions.test.ts` (pure, run) and `settings.test.ts` (Encore) for the stricter-only
settings, `packages/figentra/identity/src/core/better-auth/__tests__/client.test.ts` (the client's step and trust), the console's
`trusted-devices-model.test.ts` and the app's `trusted-device-model.test.ts`.

## A guardian helps a minor back into their login (ACA-2776)

`POST /internal/identity/athlete-login-help` (`athlete-login-help.ts`, rules in
`athlete-login-help-rule.ts`): identity's half of people's `POST
/people/athletes/:athleteId/own-login/help`, its only caller, which checks the guardian side first
(an active guardian of THIS child with parental authority, under 18, a fresh step-up). Called with
the guardian's own AuthData. In one transaction with the account row locked: every session of the
athlete's account ends, its passkeys go when asked (and every trusted device), and
`athlete_login.helped` is written on the account (the guardian is the actor; counts and the channel
word only). `confirm` (where the new invite goes) must be the address or the VERIFIED number the
account already holds, else `identity_athlete_help_not_on_record` and nothing changes. Refused
(recorded as `athlete_login.help_refused` with the word): an API key, a read-only or purpose-bound
token, a support session or the account itself (`not_allowed`); no such account (`not_found`); an
account used beyond the athlete's own login: a membership in another academy or with any persona
but athlete, a staff grant, the Ops roster (unreadable counts as on it), an Oversight official
(`account_wide`). Behind `identity.guardianLoginHelp`, read here too.

### Threat model

In model: a guardian, or a stolen guardian session, taking over the child's login (the invite goes
only to what the account already holds, typed to confirm; a step-up is asked; co-guardians and the
athlete are told; audited and in the access log); a guardian reaching beyond the child's login (a
staff member, another academy's member, an operator: `account_wide` before any write); an operator
in a support session, an API key or a narrowed token acting for the guardian; a replayed or raced
help (the row lock, idempotent deletes, the event in the same transaction; people's idempotency
key); probing accounts by id (`not_found` for both unknown and not-an-athlete-login). Out of model:
a guardian who already holds the child's own mailbox or phone (the academy's custody record is the
control there), a hostile database administrator.

### What each route parses (auth-read rule, 24 Nov)

| Route | Methods | Parsed by | Content types | Counted or refused |
| --- | --- | --- | --- | --- |
| `POST /people/athletes/:athleteId/own-login/help` | POST | Encore's typed decoder | JSON | the guardian's own active link, a fresh step-up, an `Idempotency-Key`; value-free refusals |
| `POST /internal/identity/athlete-login-help` | POST | Encore (internal only, not exposed) | JSON service call | the guardian's forwarded AuthData; refusals recorded as security events |

No Better Auth route is added or changed.

### Following the flow to where the user lands

No redirect and no new host: the help is one JSON call from the family app. The athlete lands on
the existing invite page (`join/[token]`, the `AuthInvite` board) from the email or the text, signs
in to the login they already have and gives the date of birth on the record. No Playwright run is
needed for the help itself; the invite accept is covered by ACA-2775's run.

**Tests.** `athlete-login-help-rule.test.ts` (pure, run); the end-to-end cases are in people
`own-login-help.test.ts` (Encore, written).

## Duplicate accounts, link and merge (ACA-2777)

A person with two accounts merges account B (closed) into account A (kept). Rules and refusals in
`account-merge-rule.ts` (pure); the person's endpoints in `account-merge.ts`; the move itself in
`account-merge-store.ts`; the Ops-assisted merge and the sweep in `account-merge-ops.ts`; the Ops
endpoints in support `account-merge.ts`. Behind `identity.accountMerge` (OFF in production).

- **Self-serve.** Signed in to A with a fresh step-up: `POST /identity/me/merges` gives a one-time
  ticket (15 minutes; only its SHA-256 is kept). Signed in to B in the same flow (at most 10 minutes
  old, with B's second step when B has one; never a key, a narrowed token or a support session):
  `POST /identity/me/merges/prove` with the ticket and A's address typed. A then confirms with a fresh
  step-up and chooses the primary address: `POST /identity/me/merges/:mergeId/confirm`, and the
  merge runs. `GET /identity/me/merges` shows an unfinished one; either account stops it with
  `POST /identity/me/merges/:mergeId/cancel` until it runs.
- **Ops-assisted.** For someone who can't prove one account: an operator holding `support` asks
  (`POST /support/operator/account-merges`, a reason); ANOTHER operator holding `support` approves
  (`PUT …/:id/decision`), never the asker and never one of the two accounts; both accounts are told
  at their own addresses and the merge runs 72 hours later (the 15-minute sweep) unless either
  account or an operator stops it. Not approved in 7 days: lapsed. Every refusal is checked again
  when it runs.
- **Refused** (one value-free word each, recorded as `account_merge.refused`): the same account;
  either erased, merged or unknown (`not_found`); mid-deletion; an operator (or an unreadable
  roster) or an Oversight official; an SSO identity, SCIM group or verified SSO domain owns either;
  mid-recovery (an operator recovery or factor reset, a staff second-step reset window, an address
  change pending or in its undo window); two different verified national identities (UAE PASS sop2 /
  sop3); an unconfirmed address; already in another unfinished merge.
- **What moves**, in one transaction with both account rows and the merge row locked: memberships
  (combined per academy: a suspension holds, then active, pending, left; personas united), linked
  identities (Google, Apple, UAE PASS), passkeys, the password and authenticator (and backup codes)
  only when A has none, sign-in history and known devices. B's sessions and trusted devices end; B is
  closed (`merged_into`, its address renamed, never signs in: `account-deleted-check.ts`); the
  address not kept is A's alias for 90 days (`email_aliases`: an invite to it reaches A, nobody else
  takes it). `identity.account-merged` is published before the commit (ids only, every academy B was
  in): each service moves its own rows (`services/platform/service-kit/account-merge.ts`; iam moves grants and bumps
  both grant versions; people moves guardian links). `services/platform/service-kit/__tests__/account-merge-coverage.test.ts`
  checks every service's move list against its migrations and that every service that erases also
  merges (medical and mediaday keep authorship only, so have nothing to move).
- **Later erasure.** When A is erased, B is erased on the next run of the erase job, so
  `account-erased` reaches the rows that still name B as who did something.

### Threat model

In model: taking over another person's account by merging it (proof of BOTH: a fresh sign-in to B
with its second step, A's fresh step-up twice, A's address typed by B's side; a ticket that is
single-use, short and stored hashed; every refusal value-free, no enumeration: a wrong ticket or a
mistyped address both answer `not_found`); a merge that widens access (an operator's or official's
account, an SSO-managed account and an account in recovery are refused; outside assistant connector
grants of B are deleted, not moved; grant caches are invalidated); a single rogue operator (two
operators, never the asker or one of the accounts, a 72-hour window in which both accounts are told
and either can stop it; the refusals are checked again when it runs); a replayed or raced step
(idempotency keys, the merge row and both account rows locked in a fixed order, guarded state
changes); a person merged into the wrong account by another person's national identity (two
different verified identities are refused); a failed fan-out (the publish is inside the transaction
and every subscriber is idempotent, so redelivery converges). Out of model: a person who holds both
accounts' credentials and second factors already (they are that person), a hostile database
administrator.

### What each route parses (auth-read rule, 24 Nov)

| Route | Methods | Parsed by | Content types | Counted or refused |
| --- | --- | --- | --- | --- |
| `POST /identity/me/merges` | POST | Encore's typed decoder | JSON | the person's own session, a fresh step-up, rate limited per account |
| `POST /identity/me/merges/prove` | POST | Encore's typed decoder | JSON | B's own session (≤ 10 min, B's second step), an `Idempotency-Key`, rate limited per account |
| `POST /identity/me/merges/:mergeId/confirm` | POST | Encore's typed decoder | JSON | A's own session, a fresh step-up, an `Idempotency-Key` |
| `GET /identity/me/merges` | GET | Encore | none | the person's own session |
| `POST /identity/me/merges/:mergeId/cancel` | POST | Encore's typed decoder | JSON | either account's own session, an `Idempotency-Key` |
| `POST/GET/PUT /support/operator/account-merges…` | POST, GET, PUT | Encore's typed decoder | JSON | `support` on the roster, a fresh second factor, a reason, an `Idempotency-Key`; identity checks again |
| `/internal/identity/account-merges/*` | POST, GET | Encore (internal only, not exposed) | JSON service call | the acting operator's facts; refusals recorded |

No Better Auth route is added or changed; B's own sign-in uses the existing sign-in routes.

### Following the flow to where the user lands

No redirect and no new host: every step is a JSON call from the console or the app. The proof of B
is a sign-in to B that the client makes beside A's session (the web console keeps B's bearer token
for the one call; the phone app keeps two tokens) and A's session is never replaced. After the merge,
B's tokens fail and a sign-in with B's address lands on A when that address was kept, or is refused.
The screens (account settings, family app, Ops roster) are design-first (ACA-2786); one Playwright
staging run of the two-sign-in flow is asked for once they exist.

**Tests.** `account-merge-rule.test.ts` and `services/platform/service-kit/account-merge*.test.ts` (pure, run);
`account-merge.test.ts` (Encore, written: the acceptance cases, every refusal, the Ops flow, the
erasure follow-on) and people `account-merge.test.ts` (Encore, written: guardian links move).

## An ended session stops working at once (ACA-2919; ACA-2773 uses it too)

One mechanism for every way of ending a member's sessions: `token-revocation.ts` (reads and writes) and
`token-revocation-rule.ts` (the pure rule and its cache). The authHandler (`auth.ts` `resolveAuth`) runs it on
every credential it is shown: session cookie, session bearer token (browser, phone, desktop), JWT and API key.

- **Stamps.** `token_revocations` (migration 57) holds, per member, a revoked-before time for every academy
  (scope `*`) and one per academy (scope = the tenant uuid). `revokeTokensBefore` is the only writer, a stamp
  only moves forward, and each write is a `session.revoked` security event with ids and words only
  (`via: revoked_before`, the cause, `scope: all | academy`).
- **Who moves it.** Every academy: "This wasn't me" (`endEverySession`), "Sign out everywhere"
  (`/auth/revoke-sessions`, before the rows go; refused and retryable when the stamp can't be written), a password
  reset (`onPasswordReset`), an operator or staff factor reset and an approved recovery (`resetOperatorFactorIn`,
  in its transaction; a recovery's kept session sits at the stamp and stays live), an account claimed by its
  domain's single sign-on (`secureClaimedAccount`), an unproven account purged, an account deletion, a member
  recovery cancelled from its link, a guardian helping a minor back into their login, an address change undone,
  and the account merged into another (its sessions end). One academy: a removal, leaving and a directory
  deprovisioning (`endAccess`, ACA-2773: causes `removed`, `left`, `deprovisioned`, before its sessions end or
  move). A path inside a transaction that ends the rows writes the stamp in that transaction
  (`revokeTokensBeforeIn`); `token-revocation-paths.test.ts` fails on any new path that deletes every session of a
  member without it.
- **The check.** A credential issued before the every-academy stamp is refused (`identity_session_ended`); an
  API key belongs to its academy, so only an academy's stamp reaches it. An academy's stamp refuses a credential
  issued before it while it names that academy (session `activeTenantId`, JWT claim, API key) or the request
  resolved to it; the member's other academies and every other member are never touched. A JWT's session (its
  `sid`) must still be live, so "Sign out" on one device and "Sign out other devices" end the JWTs minted from
  those sessions too. Issue times: a JWT's `iat` (whole seconds, rounded against the token), a session row's or
  an API key's creation; an unknown issue time under a stamp is refused.
- **The switch (kill switch, CTO FIG-88).** The platform flag `identity.tokenRevocationCheck` decides whether the
  authHandler runs the check: on in development and staging, OFF in production (HIGH) until the test track's
  adversarial verify of ACA-2919 passes, then ON. `identity.emailStepUpForEnrolled` (ACA-2901 f3/f4) and
  `identity.academyRemoval` (ACA-2773) go on in production only after it. Once on, the flag store refuses a plain
  "off" (config `incident-only-off.ts`): the only way off is the Ops incident pause (`/support/operator/
  token-revocation-check/pause`; `platform_config`, a fresh second factor and a reason; an operator trail row and
  a `token_revocation_check.paused` security event; every other operator emailed and every academy's owners told),
  which turns the check back on by itself 60 minutes after it began (migration 58 bounds a pause to 60 minutes;
  pausing again never extends it; an operator can end it sooner). The flag and the pause are read every 5 s per
  instance; a flag the store can't answer keeps the last good reading, or runs the check (fails closed). The stamps
  are written whatever the switch says.
- **Stale-while-error.** When the stamps (or a JWT's session) can't be read, an instance answers from its last good
  read for at most 5 minutes (`STALE_MAX_MS`), with a log line carrying the metric
  `identity_token_revocation_stale_reads` each time (and a running count in the switch's state); then it refuses
  (fails closed). A member with no good read is refused at once.
- **Five seconds, closed.** Stamps and a JWT's session answer are kept in the instance's memory for at most 5 s
  (`REVOCATION_TTL_MS`; the cache refuses a longer TTL); the writer's own instance drops its entry at once. A read
  that fails is never cached; past the stale window above it refuses the request.
- **Support sessions** follow their own rule (`supportAccessOf`: refused within 3 s of the grant ending) and are
  not checked here.
- **Known edges.** A member removed from an academy and later invited back signs in once more before that academy
  accepts their old session (accepted as designed, CTO). Refresh-token families (migration 51) need no separate
  revocation: a family is live only while its session row is (`familyLiveForSession`, the refresh reads the row),
  so ending the rows ends the families, and a rotated JWT dies with its session through the same `sid` check.
  "Sign out other devices", a password change and a confirmed address change keep the caller's own session and
  move no stamp: the other rows end, and the JWTs minted from them die with them.
