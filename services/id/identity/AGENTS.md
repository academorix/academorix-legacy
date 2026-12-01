# identity — agent notes

- Better Auth authenticates; it never decides the tenant. Only `switchTenant` writes
  `session.activeTenantId`, and only after `membershipOf()`.
- `user`, `session`, `account`, `verification`, `jwks`, `passkey`, `twoFactor` and `persons`
  are global by design (credentials are not tenant data); so are `refresh_families` and
  `refresh_tokens` (ACA-2783, the session's own, read by token hash or a server-held session id). `memberships` has RLS with two keys:
  the active tenant or the row's own user (`withUser`, from AuthData).
- Regenerate `migrations/1_better_auth.up.sql` with `better-auth/db/migration`'s
  `getMigrations()` whenever the plugin set changes, as a NEW migration.
- Never log a magic link, token, OTP, sign-in code or password.
- **Refresh tokens** (ACA-2783, README "Session tokens hardened"): stored only as their SHA-256; single use (spent
  under the family's row lock, a reuse ends the family AND its session, records `session.refresh_reused` and sends
  the new-sign-in email); every refusal is the one `identity_session_ended`. A refresh-bound session's token is
  refused everywhere (authHandler as bearer or cookie, the /auth/* mount); its access JWT (`rot`) is checked against a
  live family and never mints another (`/token` refused for translated requests). A translated /auth/* answer never
  carries the session token back. Keep every new way a session is deleted going through a `DELETE FROM "session"`
  (migration 51's trigger ends its families); never end a session by moving its expiry alone.
- **Sign-in code** (`sign-in-code.ts`, `sign-in-code-rule.ts`): Better Auth's `emailOTP`, sign-in type only; issued by the magic-link request so one email carries both, and bound to the asking browser (F46). Do not mount its other routes (`DISABLED_CODE_PATHS`, pinned by a test against the installed plugin), do not let a code create an account, never surface its "expired" / "too many attempts" answers (they would reveal an account: they fold into `INVALID_OTP`), keep `/sign-in/email-otp` out of the second-factor stamp (`second-factor.ts`), and never count its tries per address (CN-7: per browser-bound code, `CODE_TRIES_PER_BROWSER`).
- **Ops sign-in** (`operator-sign-in.ts`, R1-14): a passkey, or the one-time link or six-digit code of an email sent to a roster account, bound to the asking browser by a SHA-256 challenge and its verifier; no sign-up. Keep: the request answering the same after the same time for every address; limits per address AND network, never per address alone (CN-7, CN-8); the console's routes refused from the Ops origin with `OPS_IS_PASSWORDLESS` (`OPS_REFUSED_PATHS`, the typed code always); the session from a link or code carrying no second factor; the enrolment guard (`ENROL_START_PATHS`). Never put the code in a subject, a log or a URL.
- **Academy API keys are not people.** A key (`method: "api_key"`) inherits its creator's
  grants, so every service whose reads or writes need a human mounts `humanOnly`
  (`services/platform/service-kit/read-only.ts`): identity, live, presence, studio-sync, **support** (granting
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
  lib/step-up.ts), and neither does an ownership transfer (ACA-2774: iam ownership-transfer.ts and
  tenancy org-ownership-transfer.ts call it on the offer and on the accept) or an owner grant given,
  edited or removed (iam api.ts; the person and the academy's other owners are told through
  `ownership-change.ts`).
- **Sign-in by realm** (`cbc6fc6270:docs/plans/signin-by-realm-2026-11-16.md`). A session minted on a realm's
  own host (custom-host-sign-in.ts) names its realm. One bound to an authority is an **authority
  principal** (`AuthData.principal = "authority"`, `authority`): no tenant, grants or scope, never
  operator authority, `X-Tenant-Hint` / `X-Scope-Path` ignored, rebuilt from `authority_members`
  on every request (a removal or suspension ends it at once). `lib/principal-guard.ts`, mounted by
  every service (`lib/principal-guard.test.ts` pins it), refuses it on every authenticated exposed
  endpoint not tagged `authority` or `personal`; Oversight endpoints use `authorityCaller()`. Tag
  an endpoint `personal` only when it is the person's own account and reads no academy data.
  `authority_members` / `authority_invitations` are global by design; every read filters on the
  caller's own user id or on the authority of the caller's principal.
- **An organization that requires single sign-on** (CTO ruling, 28 Nov 2026; `org-sso-rule.ts`,
  `org-sso-sign-in.ts`): enforced in Better Auth's `session.create.before` hook, never only in the
  UI. For its members every session create is **refused by default** (security review r5); the
  allow-list is `/sso/redeem`, the owner's break-glass passkey, and a derived create whose prior
  session the hook finds live, the same person's and not an impersonation (the desktop exchange,
  marked with `runDerivedSessionCreate`; Better Auth's two-step enable / disable / enrolment
  re-issue of the request's own session). Anything else, including `/verify-email`'s automatic
  sign-in, a create with no path and any new path, answers 403 `ORGANIZATION_SSO_REQUIRED` with the
  organization's name and its connection's label, recorded as `sign_in.refused` (way and route).
  The break-glass session exists only once its record is written: `sign_in.break_glass` (fail
  closed, `recordSecurityEventOrThrow`) and an `organization.break_glass_sign_in` audit line per
  academy (tenancy `recordOrganizationBreakGlass`); otherwise 503
  `ORGANIZATION_BREAK_GLASS_UNRECORDED`. Its other owners and admins are then told (tenancy
  `alertOrganizationBreakGlass`, in-app); a failed alert keeps the sign-in and is recorded as
  `sign_in.break_glass_alert_failed`. Membership or policy unreadable: refused ("try again"), never
  open. A new derived way in must mark its create and prove its prior session; never widen the
  allow-list by path alone.
  **Guests** (option A, FIG-88): the rule binds the addresses on the organization's VERIFIED
  single sign-on domains, read at each sign-in (no verified domain: no guests). An off-domain guest's
  allow-list is exactly a passkey or an email code (plus a derived create); a guest holding owner or
  admin is refused every way in (403 `ORGANIZATION_GUEST_ROLE_REFUSED`) and the grant is flagged in
  tenancy (`flagOrganizationGuestRole`: `account_members.guest_flagged_at`, an audit line per
  academy); tenancy refuses granting those roles to a guest (`tenancy_guest_cannot_hold_role`).
- **Sign-in method** (`sign-in-method.ts`): Better Auth 1.7.25 gives the hook the route TEMPLATE;
  OAuth answers are `/callback/:id` with the provider in `ctx.params` (`google`, `apple`, `uaepass`).
  Map by template and provider id, never by a concrete path.
- **Single sign-on step-up** (AuthRealmStates F, `sso-step-up.ts`): `POST /identity/me/step-up/sso`
  starts a provider round trip for the caller's realm (organization or authority), back to a host of
  that realm only; the answer stamps `session.ssoStepUpAt` on the session that asked, only when it
  names the person who asked (`sso-step-up-rule.ts`). The round trip forces a real sign-in (OIDC
  `prompt=login` + `max_age=0`, SAML `ForceAuthn`) and the answer's `auth_time` / `AuthnInstant` must
  fall inside it, else `not_reauthenticated` and nothing is stamped. `AuthData.ssoStepUpAt`;
  `lib/step-up.ts` `requireFreshSsoStepUp` (the realm's `stepUp.minutes`, ten by default,
  `lib/step-up-window.ts`) guards a named-record read. It never creates a session or changes a role.
  `services/platform/service-kit/__tests__/oversight-sso-tripwire.test.ts` fails once `services/oversight` exists and any
  named-record path is undeclared or its own `api(…)` call doesn't call it (comments ignored).
- **Guests and single sign-on** (`org-sso-rule.ts`): a guest's owner or admin role, or a forbidden
  academy-level role (iam `guestForbiddenAcademyGrants`), refuses every way in, `/sso/redeem`
  included (no early allow), and a realm host's child session or the console hand-off made from a
  live session too (`heldGuestRole`, `identity_guest_role_refused`). Domain verify / remove is
  refused while it would turn an owner or admin into a guest (`org-sso-lockout.ts`); tenancy refuses
  turning single sign-on on the same way, and while the organization has no verified domain yet
  (`tenancy_sso_required_needs_verified_domain`, r5: it would sign nobody in). Both count the
  organization's owners and admins and its academies' holders of a guest-forbidden grant (tenancy
  `organizationPrivilegedMembers`), read the policy uncached (`realmPolicyFresh`; unreadable =
  refused, `identity_sso_policy_unavailable`), and check again after their commit, undoing it on a
  lockout, so a racing pair never both land. An undo that fails answers a typed error carrying the
  lockout's words (`identity_sso_domain_undo_failed`, or `identity_sso_domain_undo_taken` when
  another organization verified the domain meanwhile) and raises `ops alert (high): sso domain
  change undo failed`. Leaving no verified domain while single sign-on is required locks out every
  owner and admin (single sign-on then signs nobody in), so the last domain's removal is refused and
  its lapse kept (r4). The daily DNS re-check never drops a lapsed domain that would lock someone
  out: it stays verified with a warning (`lapsed_protected`, its start in
  `sso_domains.lapse_protected_at`), owners and admins are told in-app every day, Ops by the log
  alert `ops alert: sso domain lapse kept verified` and, from day 14, `ops alert (high): sso domain
  lapse unresolved` (`sso.domain.lapse_escalated`); it is never removed automatically (CTO ruling,
  28 Nov 2026). It keeps only the lockout protection: single sign-on through it accepts only a
  provider subject already linked to the connection (`sso_identities`) whose account is already a
  member; no address is matched by email, no new subject linked, no just-in-time or SCIM account, no
  account taken over, no group making a newcomer a member (`not_allowed`; an owner or admin who
  never used single sign-on uses break-glass, r5) until it is proved again. Lockout and guest reads
  never slice id lists (lib/id-batches.ts: callers chunk, capped endpoints refuse). A member of a
  strict organization can't set a password (`ORGANIZATION_SSO_ONLY`).
- **Sign everyone out now / my realms** (`realm-support.ts`, internal): tenancy ends an
  organization's members' sessions of that organization's realms only (`org-sign-out-scope.ts`:
  authority and other realms' sessions survive; the caller's own kept unless chosen;
  `organization.sessions_ended` security event, counts only) and reads the caller's own authority
  places (id and role word only).

- **The OAuth 2.1 authorization server** (`oauth/**`, ACA-2714; threat model CD, SA, RP, TI, SL in
  `apps/academorix/docs/src/internal/security/threat-model-ai-surface.md`). PKCE S256 only; redirects match a registered URI byte for byte
  (`redirectUriAllowed`, imported from the assistant's threat register, never copied); a wrong client or redirect is a page
  error, never a redirect; tokens are audience-bound (RFC 8707) to the MCP resource and refused by the auth handler for every
  other endpoint; codes are single use and a second use revokes what the first issued; refresh tokens rotate and a replay
  revokes the family. Only a person's own browser session (`session_cookie`) on the sign-in host's page decides (no bearer,
  API key, OAuth token, support session or request parameter approves). Every use of a grant re-checks it live
  (`grantStanding`: membership, `ai.oauth`, the academy's AI switch, the data region). The metadata document fetch is
  fenced (https, no internal address, no redirect, 16 KB). Production stays dark (`OAUTH_DISCOVERY_ON.production`) until the
  switch-on gates; flip it together with `ai.oauth`.

- **SSO-aware connections and step-up** (ACA-2715, `oauth/realm-rules.ts` pure, `oauth/realms.ts` reads). The realms
  that govern a grant are its academy (its `security.signIn.*` policy once opted in, its single sign-on) and, when the
  academy's organization connected enterprise single sign-on, that organization for its members and its verified
  domains. Consent judges the session with `judgeRealmSession` (realm-session-rule.ts, the rule realm hosts apply, never
  a copy) plus single sign-on routing: a refusal answers `sign_in` with the provider's `/public/sso/start` and Allow is
  refused. A write scope, or any grant where a realm requires a second factor, needs a factor proved by this session in
  the realm's step-up window (strong where a factor is required; a fresh UAE PASS sign-in or an SSO with the provider's
  MFA counts). The grant ends at the realm's session lifetime and records `signed_in_with` / `step_up_at` (migration 44);
  every use judges lifetime, idle timeout (from the last use, touched at most once a minute), the way of sign-in and the
  factor again, and tokens never outlive the idle timeout. An unreadable policy refuses (never open). Leavers (iam
  `grant-changed` revoked, last role gone) and SCIM disables revoke every grant at once (`oauth/lifecycle.ts`). The press
  on a write the policy marks (`stepUp.forRecords`) calls internal `oauthWriteStepUp`. Never relax any of these without
  the threat register (CD, SA).

- **No takeover of an address by a pre-registered credential** (ACA-2430: wherever sign-up is open, the
  sandbox environments today). Anyone can register someone else's address with a password of their own; it can't
  sign in (`requireEmailVerification`), but it must never come alive when the real owner proves the
  address another way. Rule: an address that becomes verified by anything other than its own
  verification link keeps no credential and no session from before the proof. Held in three places
  (`unproven-access.ts`): migration 33's trigger on `"user"."emailVerified"` (every false -> true
  write purges unless `markOwnVerification` wrote the user's one-time mark from
  `beforeEmailVerification`, and that only for a click carrying the nonce cookie that
  `POST /signup/account` set in the browser that made the credential (migration 34; any other click,
  on any device, purges and the person sets a password later), or for our own server code with no request), Better Auth's magic-link verify (`revokeUnprovenAccountAccess`, pinned by
  `unproven-access.test.ts`), and `purgeUnprovenAccess` where an unverified account is claimed (an invite
  in `createUser`, a second sign-up for it in `registerAccount`). Any new route that verifies an address
  needs a test in `unproven-access.test.ts`; never `UPDATE "user" SET "emailVerified"` without it.

- **The sign-up nonce cookie has limits, and they are intended** (ACA-2430, `unproven-access.ts`): a
  password survives verification only when the click comes from the browser that signed up. Everything
  else purges, and the person (still signed in by the link) sets a password with a sign-in link or
  "Forgot password?". Where that bites: (1) **cross-site hosts** (dev and preview, should sign-up ever be opened there; today it is open only in local and test), where the console (workers.dev) calls
  the API (encr.app) cross-site, the `SameSite=Lax` cookie is dropped by the browser, so testers there
  always lose their password at verification (staging and production are same-site: the API and console
  share `academorix.com` / `academorix.online`, and the production cookie is `Domain=academorix.com`; the
  cookie name carries the environment so it can't collide with another environment's); (2) the link
  opened in **another browser** (Chrome to Safari), **another device**, or the **in-app browser of a mail
  app** (it has its own cookie jar); (3) a user who clears cookies between sign-up and the click. Do not
  "fix" any of these by trusting more clicks: a click that cannot prove it is the signing-up browser is
  exactly what an attacker's sign-up produces. `POST /signup/account` also refuses a non-JSON body or an
  `Origin` that is not ours (login-CSRF: a form from another site must not plant the cookie in a victim's
  browser), and Better Auth's own `POST /auth/sign-up/email` is closed to HTTP callers (server-side calls
  only), so no sign-up skips the nonce, Turnstile or the ceiling.
- **Turnstile and the ceilings** (`turnstile.ts`; policy = settings `security.turnstile.enforce` (default
  off), `security.signup.newAccountsPerHour`, `security.turnstile.nativeMagicLinksPerHour`, platform scope
  so each environment is switched on alone). Fail closed: a Settings Service outage with no policy read
  yet reads as enforcement ON, a cache outage refuses both global ceilings, and enforcement on with no
  `TurnstileSecretKey` refuses web sign-up and the web sign-in link. So an outage refuses web sign-up
  rather than opening it. The native apps (no `Origin`) are not asked: their magic links for addresses
  with no verified account share the hourly ceiling, and once it is spent no link is sent to such an
  address (same answer, no oracle); verified accounts are never counted. App Attest / Play Integrity is
  the follow-up that closes the `Origin` bypass.
- **Turnstile on the password forms** (ACA-2952 wave 2; `password-turnstile-rule.ts` pure, the gate
  `requirePasswordTurnstile` in `turnstile.ts`): password sign-in (`/auth/sign-in/email`), the reset
  request (`POST /identity/password/forgot`, `/auth/request-password-reset`, `/auth/forget-password`) and
  the reset confirm (`POST /identity/password/reset`, `/auth/reset-password`), actions `password-sign-in`,
  `password-reset`, `password-reset-confirm`. Switch: the global flag `identity.turnstile.passwordForms`
  (off everywhere; unreadable = the last reading, else off, so sign-in never waits on config). Asked only
  of a request with an `Origin` that is not the Ops origin (native apps and Ops are not asked; the same
  `Origin` bypass as the sign-in link). Once asked, fail closed with the `identity_turnstile_*` codes.
  `GET /signup/availability` answers `passwordCaptcha` so the console renders the widget.

- **Staff second-step reset** (ACA-2767, `staff-factor-reset.ts`, README "Staff second-step reset"): owners and
  admins of the WHOLE academy only (`staff.security.reset`, role-only in `@academorix/iam`: never a custom role, a
  single grant or an API key), a fresh strong factor of the caller's own (never `email_code`), a reason, never in a
  support session. Keep: the refusal order (caller, reason, factor, then the target; `not_found` before anything about
  someone outside the active academy), "account-wide" as ONE word for another academy / the Ops roster / Oversight /
  an unreadable roster, the reset and its `member_factor_reset.done` event in one transaction with the membership
  locked and re-read, and the memberships writes through the target's own RLS key (`set_config('app.user_id')`).
  Never widen it to an account with another membership: the reset is account-wide, so those go to Ops support.

- **Member self-serve recovery** (ACA-2768, `member-recovery.ts`, README "Member self-serve recovery"): keep the
  start step's ONE answer at the floor for every address (an operator, an official or an account with no factor is
  told why only in its own mailbox), the code bound to the asking browser's verifier, the wait's floor (72 hours;
  academies only lengthen it; the longest of the member's academies), the shortening only for a UAE PASS link OLDER
  than the request and confirmed by this sign-in, the eligibility re-check at completion, the clearing and its event
  in one transaction, and "This wasn't me" ending every session each time. Cancelling and stopping work whatever the
  flag says; nothing completes while it is off. The devices' and number's notice (`member-recovery-notice.ts`) carries
  the email's own link and words that never send the member back to the email (the mailbox may be the attacker's);
  its text goes every time. Keep the flag OFF outside development until the cancel page its links open exists.

- **Account changes** (ACA-2772, README "Account changes: one table"): every change to how an account is reached is a
  row in `account-events.ts` and is told ONLY through `recordAccountChange` (account-change.ts): claimed once by a hash
  of (account, event, key) in `account_changes`, then the security event, one audit line per active academy, the
  `account-change` mail (15 languages; the change, time, device label, coarse place, "This wasn't me" → recovery),
  the push and the operator trail, as the row says. A new way to change an account adds a row and calls the
  dispatcher; never send a factor / password mail or write its event by hand. Events and audit lines stay value-free
  (ids and the event word); never put an address, a credential id, a code, a device or a place in them.

- **Change email and password** (ACA-2771, README "Change email, password and sign-in history"): an address changes
  only through `email-change.ts` (a fresh second step, a code to the NEW address, the old one told with the 7-day undo,
  the old one held until then) or an academy's proposal the staff member confirms (`email-change-proposal.ts`,
  `staff.email.propose`, role-only). Never write `"user".email` anywhere else, never re-enable Better Auth's
  `changeEmail` or `/change-email`, and never let a taken address answer differently from a free one. A password is
  set by the person only (`password-change.ts`: the current one, or a fresh second step for an account without one).

- **Trusted devices** (ACA-2770, README "Trusted devices"): a device skips the sign-in's second step only through
  `trusted-device-plugin.ts` (`/auth/trusted-device/sign-in`, inside Better Auth's password-proved challenge) and is
  trusted only through `trusted-devices.ts` right after a sign-in with the authenticator app. Never re-enable Better
  Auth's own `trustDevice` (its body flag is cleared), never stamp a second factor on a trusted-device session (it must
  never count for a step-up, the Ops gate or a realm's factor), never trust or accept one for an operator, an official
  or an "always ask" role, and void every device (`forgetAllDevicesIn` / `forgetAllDevices`) on any new path that
  changes a password, an address or a factor.

## PII

| Data                                                 | Table                      | Class        | Notes                                                               |
| ---------------------------------------------------- | -------------------------- | ------------ | ------------------------------------------------------------------- |
| Account changes told (event word, SHA-256 of the change's key, user id) and countries signed in from (HMAC of user + country code) | `account_changes`, `known_countries` | internal | global by design, code-enforced; never returned or logged; `account_changes` swept after 30 days (sign-in residue job) and with the account; the code of a country is never stored |
| Name, email                                          | `user`                     | pii          | the user themselves; staff through memberships; an organization's owners / admins for its members (internal `userDirectory`, read at request time, never stored by tenancy); operators see an organization owner's name on the ops academies list (support, ACA-2633, name only) |
| Password hash                                        | `account.password`         | secret       | never read outside Better Auth                                      |
| Session tokens, IP, user agent                       | `session`                  | secret / pii | never returned except the bearer token to its owner                 |
| Users, sessions, sign-in activity (Better Auth dashboard) | Better Auth Infrastructure (external) | pii | only where secret `BetterAuthApiKey` is set (`dash()` plugin); owner decision 2026-10-03 — list it as a processor in the privacy notice |
| Sign-in history (time, coarse browser / OS label, new-device flag; ACA-2771: method word, the edge's ISO country code, outcome incl. refused password tries) | `sign_in_events` | pii | the user, via `GET /identity/me/security/history` (last 90 days); the active academy's `audit.view` staff (owner / admin) for its own members' sign-ins only (never refused tries or the country), with their name, via `GET /identity/security/sign-ins` (row 12.33); no user agent, no IP, no city; kept 90 days (daily sweep); deleted with the user (erase) |
| Address changes (ACA-2771): the new address, the previous address held for the undo, an HMAC of the code, a SHA-256 of the undo token, the proposing staff member's id and academy | `email_changes` | pii | global by design, code-enforced: the person (`GET /identity/me/email/change`), the proposing academy's owners / admins for their own proposal (`GET /identity/staff/:userId/email/proposal`); never logged, never in an event or audit line (ids and words only); swept 30 days after its window, deleted with the account (erase) |
| Trusted devices (ACA-2770): coarse device label (browser, system), client word, trusted / last used / until times; the device token as a keyed HMAC only (and the one before its last use) | `trusted_devices` | pii | global by design, code-enforced: the person only (`GET /identity/me/trusted-devices`, never a token); deleted by "Forget" (one or all), every password / address / factor change, a recovery and two-step off; swept when expired (daily); deleted with the account (erase); never logged |
| Phone number + verified flag | `user.phoneNumber`, `user.phoneNumberVerified` | pii | optional, for phone sign-in on mobile; unique; only the owner and Better Auth read it; `GET /identity/me` returns it to its owner once verified (spec 057 V.35); cleared by the account erase |
| Preferred name (spec 057 V.35) | `user.preferredName` | pii | global by design; written only by its own user (`PATCH /identity/me/profile`, idempotent, ≤ 60 chars, no hidden / bidi characters); returned to them on `GET /identity/me`; never audited (personal, no academy); cleared by the account erase |
| Character avatar (`apps/academorix/docs/src/internal/standards/ui.md`, "Avatars") | `user.avatar` (jsonb; migration 25), `user.avatarChoice` (the first set's face id, read as parts and cleared on the next save) | internal (a preference, not a likeness) | a small object of preset ids from the allow-lists in `@academorix/domain` (`parseAvatarConfig(…, "member")`), nothing else is stored (code check + column shape and size check); global by design; written only by its own user (`PATCH /identity/me/avatar`, idempotent); returned to them on `GET /identity/me`; in their data export; never audited; cleared by the account erase |
| Phone numbers sent for verification (Twilio Verify, WhatsApp/SMS) | Twilio (external processor) | pii | only where the Twilio secrets are set; number and code never logged here; list Twilio as a processor in the privacy notice |
| Demo-world account passwords (staging) | credential hash in `account` | secret | value = secret `DemoAccountPassword`, set by `ensureDemoAccount` only where the seed policy allows demo data; never logged, returned or in a file |
| Preview operator account (row 14.25) | `user` (`operator@preview.academorix.test`), credential hash in `account` | internal | created by `ensureDemoAccount` only where fakes are allowed (previews, `encore test`), password = `DemoAccountPassword`; on the support roster for the recorded inbox |
| Dev tools seed sign-in (owner 26 Nov): the Cloudflare Access identity of whoever pressed "Sign in now" (Access email, or a service token's client id) | audit log `auth.dev_sign_in` (`changes.accessIdentityHash`) | internal (salted hash) | test environments only (local, dev, previews, staging-gcp / staging-aws; never production); seed accounts (`DEMO_ACCOUNTS`) only, and only while every academy of the account is a seeded demo academy (`tenancy.demoTenantIds`); the Access token is verified (`Cf-Access-Jwt-Assertion`, lib/cf-access.ts; team `academorix.cloudflareaccess.com`, AUDs in `cfAccess.*`, previews none so no Dev tools there; on staging the console Worker verifies it first too, RS256 / `iss` / `aud` / `exp`, fail closed, its `CF_ACCESS_AUD` from Infisical `/ci` at deploy, staging-aws none until its own Access app exists) and never stored, logged or returned; the identity is kept only as `hashClientHint` salted with the auth secret (dev-seed-sign-in.ts) |
| Preview phone codes (row 14.25) | cache `identity/preview-phone/:phone` | secret (hash) | previews only (fake Twilio Verify, phone-verify.ts): SHA-256 of the number and of number + code, 10 minutes, single use, 5 attempts; the code itself only in the preview's recorded inbox |
| TOTP secret (Better Auth's own backup codes are no longer made or accepted, ACA-2707) | `twoFactor`                | secret       |                                                                     |
| Backup codes (ACA-2707): keyed HMAC-SHA-256 of account + code under `BetterAuthSecret`, batch, used time; the code lockout of an account without an authenticator app | `backup_codes`, `factor_lockouts` (migration 38) | secret (hash) / internal | global by design; ten per account, shown once in the answer that made them and never stored in the clear, logged, returned again or audited; compared in constant time and spent atomically; new ones only after a fresh second factor (ACA-2764: for every account with a factor; regenerating voids the old set, emails `backup_codes_regenerated` and records `backup_codes.regenerated` with a count only); deleted with the user |
| Operator recovery requests (ACA-2707): the requester's user id, status (a pending one may be withdrawn: `cancelled`), times, the deciding operator's user id | `operator_recovery_requests` (migration 38) | internal | global by design; the requester (`GET /identity/me/operator-recovery`) and `platform_config` operators (Ops list: the requester's name only); emails carry no address of anyone else, no code and no sign-in link; every step a security event (ids and reason words); deleted with the user |
| "Reset second step" requests (ACA-2707 wave 0): the target's and the asker's user ids, the asker's reason (operator free text), status, times, the deciding operator's user id | `operator_factor_reset_requests` (migration 46) | internal | global by design; only the Support Service's Ops endpoints (`roster` or `platform_config` operators: names and the reason, never an address); two operators, never the asker alone or the target; the approval clears the target's factors in the same transaction; every step a security event (ids, counts and reason words); deleted with either account |
| Member recovery (ACA-2768): the account's user id, status, times, the wait in hours, how it ended or was shortened (words); a keyed hash of each emailed code and the SHA-256 of the asking browser's verifier; the SHA-256 of the cancel, close and status tokens | `member_recovery_codes`, `member_recovery_requests` (migration 50) | internal / secret (hashes) | global by design; the requesting browser (status token) and the holder of an emailed link only; codes and tokens never stored in the clear, logged, returned again or audited; mails go to the account's own address only; the "This wasn't me" link also rides the member's own notice (inbox row, push, a secure short link in their text), never a log; owners get the member's id, never a name or address; every step a security event (ids, counts, words); codes deleted a day after they lapse; everything deleted with the user |
| "This wasn't me" links of the email-unlock notice (ACA-2901 f4, behind `identity.emailStepUpForEnrolled`) | `wasnt_me_links` (migration 42) | secret (hash) | SHA-256 of the link's random id, the member, the surface (`idle_lock` / `step_up`), expiry (7 days) and when it was used; the signed token itself only in the member's email and inbox notice, never logged; single use; `POST /identity/me/wasnt-me` needs the member's own session and a fresh second factor, then ends every session of that member only; audit lines (`step_up.email_code_used`, `session.ended_everywhere`) carry ids, the surface, a count and the IP / UA as `hashClientHint` hashes salted with the auth secret; deleted with the user |
| Revoked-before stamps (ACA-2919; ACA-2773 removal uses them) | `token_revocations` (migration 57) | internal | member id, scope (`*` = every academy, or the academy's tenant uuid), the revoked-before time, a cause word; no personal data; global by design, read by the authHandler by the verified credential's member id only (code-enforced); deleted with the user; each write is a `session.revoked` security event with ids and words only |
| The revoked-before check's incident pause (ACA-2919 kill switch) | `token_revocation_check_pauses` (migration 58) | internal | the pausing / ending operator's user id and times only (the reason is in the support operator trail); at most 60 minutes per pause (CHECK); global by design, written and read by identity alone (token-revocation-switch.ts); each pause and early end is a security event in the Ops realm |
| Passkey public keys                                  | `passkey`                  | internal     |                                                                     |
| Device keys (ACA-810, ADR 0076): user id, purpose, WebAuthn credential id, COSE public key, signature counter, platform attestation format + verified flag, AAGUID, device type, origin, label; binding challenges as SHA-256 | `device_credentials`, `device_binding_challenges` (migration 40) | internal | global by design, code-enforced by the caller's user id; the person sees and revokes their own (`/identity/me/device-keys`); products only ask `verifyDeviceProof` (yes / no + the key's attestation), never read a key; no private key, face or finger anywhere; deleted by the account erase (`account-erase-job.ts`) and with the user row |
| Given / family name                                  | `persons`                  | pii          | cross-academy person; read by its user or through a membership      |
| Memberships (who belongs to which academy, personas) | `memberships`              | internal     | the user and the academy's staff; internal `tenantActivity` (ACA-2633) answers the Support Service only the newest `last_active_at` per academy, read in each academy's tenant context: a time, never who |
| Sign-up / magic links (local dev outbox)             | memory (local / test only) | secret       | never logged; `GET /dev/signup-outbox` is `not_found` outside local |
| One-time sign-in values (magic link: the plain address in `value`; typed sign-in code `sign-in-otp-<email>` and its browser binding `sign-in-code-browser:<email>`: the plain address in `identifier`, the code only as a keyed HMAC; reset / delete-account / two-factor trust: the user id; the website's deletion link `account-deletion-web:<SHA-256 of the token>`: the user id, 60 minutes, spent when pressed (ACA-2557); phone code: the number in `identifier`) | `verification` (Better Auth) | secret / pii | live for the link or code's own life (15 min for a magic link, 10 for a typed code); deleted by the daily `identity-purge-sign-in-residue` cron an hour after expiry, and at once by the account erase (`sign-in-residue.ts`, ACA-1450) |
| Ops sign-in requests (user id, link hash, code as an HMAC keyed with the auth secret, browser challenge) | `operator_sign_in_requests` (migration 27) | secret | operators on the roster only; 10-minute life; deleted an hour after expiry by the same daily cron and by the account erase |
| Appearance preference (mode, colour preset, text size) — spec 043 | `user_preferences` | internal | global by design (per user, not per academy); read / written only by its own user (`/identity/me/appearance`); no personal data |
| Sign-up nonces (user id, SHA-256 of a cookie nonce, expiry) | `signup_nonces` | internal | global by design; ties a verification click to the browser that made the password (cookie `academorix-signup-nonce`, httpOnly, SameSite=Lax, 24 h, single use); only the hash is stored; deleted with the user |
| Sign-in link browser binding (ACA-2233): keyed hash of the asking browser's random cookie value, beside a SHA-256 of the link's token | `verification` (`one-time-link-browser:<hash>`) | secret (hash) / internal | global by design; lives the link's 15 minutes; the value itself is only in the browser's HttpOnly cookie `academorix-link-browser-<env>` (one value per browser, set for every address alike); a confirm from another browser consumes nothing (`one-time-link-browser.ts`); never logged |
| Own-verification marks (user id, expiry) | `email_verification_marks` | internal | global by design; written for 30 seconds by `beforeEmailVerification` and consumed by the `purge_unproven_access` trigger (migration 33); no personal data beyond the user id; deleted with the user |
| Sign-up claims (SHA-256 of the claim, user id or email, times) | `signup_claims` | internal / pii (email) | global by design; the raw claim lives only in the signing-up tab; 30-min expiry, swept a day later; answers one bit via `POST /signup/status`, never exchanged for a session |
| Breached-password re-checks (email, SHA-1 prefix, HMAC of the suffix) | `breach_rechecks` | pii (email) | spec 044: queued only when the k-anonymity lookup missed its 1.5 s deadline; the suffix is stored as an HMAC keyed with `BetterAuthSecret`, never in the clear; the row is deleted once the hourly re-check settles it |
| Password-range lookups | Have I Been Pwned range API (external) | none | only the first 5 hex characters of the password's SHA-1 leave the service (`Add-Padding: true`); no key, no account data |
| UAE PASS verification level (sop2/3), verified EN / AR names (ADR 0011, 16.6) | `uae_pass_links` (keyed by the UAE PASS uuid = `account.accountId`) | pii | global by design; an SOP1 login is refused before anything is stored (row 16.4); the user via `GET /identity/me`; other services get only "verified" user ids (`verifiedUsers`, internal); never the Emirates ID number; deleted by the account erase |
| Academy API keys (name, prefix, SHA-256 of the key, creator, last used) | `api_keys` (RLS ENABLE + FORCE; a hash-only lookup policy for the authHandler) | secret (hash) / internal | the secret is returned once by `POST /identity/api-keys` and never stored, logged or cached; lists show the prefix only; `settings.tenant.edit` manages; create / revoke audited |
| Custom-domain sign-in (ADR-0014 §4, row 15.23): one-time code hash, PKCE challenge, host, tenant; child sessions with `customHost` / `parentSessionId` | `custom_host_codes`, `session` | secret (hash) / internal | global by design; codes live 60 s, single use, only the SHA-256 stored; a child session ends with its parent (sign-out) and when the academy removes the domain (`custom-domain-removed`) |
| "Open in console" handoff (spec 054 OD-4, row 4.39): one-time token hash, the phone's session, tenant; the console's child session (`parentSessionId`) | `console_handoff_tokens`, `session` | secret (hash) / internal | global by design; tokens live 60 s, single use (burnt on the first attempt), only the SHA-256 stored; the token travels only in the console URL's fragment; a browser signed in as another user keeps its session; the child session ends with the phone's |
| Outside assistants' OAuth (ACA-2714, flag `ai.oauth`, off in production): client records (id, name, exact redirect URIs, the metadata document address or registered fields; no contact, logo or policy link), grants (user id, academy id, client, scopes, audience, 90 days or the academy's session lifetime, last used, revoked; how the consent was signed in as a method word and the time its factor was proved, ACA-2715 migration 44), codes (2 min, single use) and tokens (access 10 min by its id only; refresh 30 days, rotating, as SHA-256) | `services/platform/identity` (`oauth_clients`, `oauth_grants`, `oauth_codes`, `oauth_tokens`, migration 43; global by design, every person's read filters on their own user id) | the person sees their own grants (`GET /identity/oauth/grants`) and revokes them; the client gets only its own code and tokens, bound to one audience; the academy comes from the session at consent, never from the client; every issue, refresh, revoke and replay is audited with ids only; signing keys are `secret("OAuthSigningKey")` / `secret("OAuthSigningKeyPrevious")`, set by a human; ended rows deleted after 30 days, unused registered clients after 30 days |
| Desktop app sign-in (backlog 3D.4): one-time code hash, state hash, PKCE challenge, the browser session, when it signed in, its custom domain, tenant; the app's own session (not a child: `parentSessionId` null, `client = 'desktop'`, user agent `AcademorixDesktop/…`); `session.client` on every session | `desktop_sign_in_codes`, `session` | secret (hash) / internal | global by design; codes live 60 s, single use (burnt on the first attempt), only SHA-256 hashes stored, bound to the PKCE challenge and the state (checked in constant time); who may mint is read from the session rows, never from the transport: a browser sign-in only (no desktop or phone app session, no console session handed over from a phone, no operator), from a console `Origin`, signed in within the smaller of 24 h and the academy's session lifetime, with a second factor proved in that time where the account has one; the exchange is public and limited per network; the app's session keeps the browser sign-in's `createdAt` (the academy lifetime is not restarted), carries its custom domain (ended with it), is listed and revocable like any other, and is ended by `POST /identity/desktop/sign-out`; created / revoked are audited (ids only), the sign-in history row is always written and the new-sign-in mail always sent |
| Emailed step-up code (sites revamp, board EditorStepUp): keyed HMAC of user + session + code (never the code), attempts, send time, the asking session's id; one mail with the code to the member's own address | cache `identity/step-up-code/:user` (`stepUpCodes`, 10 minutes) | secret (hash) | single use, bound to the session that asked (another session neither confirms it nor replaces it while it lives: refusal `identity_step_up_code_waiting_elsewhere`), 5 attempts, 3 sends per 15 minutes; never logged, returned or audited; only for a member with no authenticator app and no passkey (an enrolled member is refused at send and confirm), never for an operator or inside a support session; always stamps `secondFactor = email_code` (replacing any older label), which counts for the site editor's step-up actions (take the site offline, back to the classic site, revoke a widget key) but not for closing the academy (an ownership transfer, when built, must call `requireFreshStrongSecondFactor` too), which needs a factor from an authenticator app, a backup code or a passkey (refusal `step_up_authenticator_required` for a member with none); it is not an enrolled factor (`requireEnrolledSecondFactor`) and not a realm's second factor (`realmFactorProved`); refused at send and confirm while a realm's factor is due and to an authority principal |
