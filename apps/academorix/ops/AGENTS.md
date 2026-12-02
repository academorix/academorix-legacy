# apps/academorix/ops — agent guide

Read ADR-0015 (`apps/academorix/docs/src/internal/adr/0015-ops-console.md`) and `apps/academorix/docs/src/internal/standards/ui.md` first.

1. The page calls only its own origin (`/api/*`); never an API origin, a token or a tenant in the page.
2. Access is the server's answer (`GET /support/session`: `operator` + `operatorFactor`); never decide it here.
3. Data comes from `@academorix/api/react` hooks over `/support/operator/*`; a new module adds an
   owner-side `/internal/ops/<service>/*` endpoint and a gated route in `support`, never a direct call.
   Exception: identity review (17.5) calls `/verification/review/*`, which gate themselves
   (Operator Flag + second factor + roster capability `verification_review`, else `not_found`).
   The requirement reviews board (ACA-2444) uses the same gate on `/verification/review/requirements*`.
   Exception: Tours (Ops > Platform > Tours, ACA-1540) calls `/assistant/operator/guides*` directly, through the
   `@academorix/api/react` hooks (`"assistant"` in the `services` list of `lib/backend.ts`); those routes carry
   `tags: ["operator-system"]` (platform content belongs to no academy, so the Impersonation Middleware lets an
   operator through), gate themselves (Operator Flag + second factor, roster capability `platform_config` for
   writes + a fresh second factor and a reason, else `not_found`: `services/academorix/assistant/src/modules/guides/actions/guides-platform.action.ts`).
   Exception: Assistant apps (Ops > AI > Assistant apps, ACA-2746, kill switch level 5) calls
   `/assistant/operator/ai-clients/*` directly through the same `"assistant"` hooks; the routes carry the same tag and
   the same gate as Tours (`services/academorix/assistant/src/modules/ai_consent/functions/policy/client-blocks.ts`): every operator reads, `platform_config`
   with a fresh second factor and a reason blocks or unblocks an outside assistant app in every academy at once.
   Exception: Website control (Ops > Website) calls `/website/operator/*` directly, through the
   `@academorix/api/react` hooks (`"website"` in the `services` list of `lib/backend.ts`); those routes gate
   themselves (Operator Flag + second factor + roster capability `website`, step-up on writes, else
   `not_found`: `services/sites/website/src/modules/site_control/services/authority.service.ts`).
   Exception: Platform settings (Ops > Platform settings, ACA-1541) calls `/settings/*` directly through the
   `@academorix/api/react` settings hooks (`"settings"` in the `services` list of `lib/backend.ts`), at the
   `platform` scope only. The service gates itself (Operator Flag + second factor; a write also needs the roster
   capability `platform_config`, a fresh step-up and a reason of 10 to 500 characters: `services/platform/settings`
   `operator.ts`, `write.ts`). What is drawn for a key comes from its build-time Form Metadata (`SETTINGS_FORM`):
   a switch, a number with its unit and limits, a choice, text, a list; never raw JSON (`lib/platform-settings.ts`).
   The code's value stays the default and the fallback: "Reset to default" removes the stored value.
   Starter policies (move 6) goes through the same `@academorix/api/react` hooks over `/support/operator/starter-policies*`
   (support gates it; tenancy owns the records).
   Exception: Notification wording (Ops > Notification wording) uses the hooks over
   `/support/operator/notification-copy*` (`useOperatorNotificationCopy*` in `@academorix/api/react`), which `support`
   gates itself (every operator reads; a write needs roster `platform_config`, a fresh second factor and a reason of
   10 to 500 characters: `services/platform/support/src/modules/ops/actions/ops-notification-copy.action.ts`, owner side
   `services/platform/notifications/src/modules/notifications/actions/platform-copy-api.action.ts`). The platform's default wording sits between an academy's own
   copy (which always wins) and the code's text; a channel the privacy rules fix is shown read-only; the variables and
   the preview come from the server, never from the page (`lib/notification-copy.ts` only shapes the answer).
   Exception: Maintenance (Ops > Platform > Maintenance, ACA-2928) calls this app's own Worker at `/ops-maintenance`
   (`lib/maintenance-api.ts`, same step-up transport as `lib/backend.ts`), not `/api/*`: the switch is a KV record the
   edge Worker reads, written by this Worker through its `MAINTENANCE` binding (`worker/maintenance.ts`). The Worker asks
   `POST /support/operator/maintenance-switch` first (Operator Flag, roster `support`, fresh second factor, reason 10 to
   500 characters, end time at most 8 hours away; operator trail) and writes only on its yes. With the API unreachable
   only break-glass ON is accepted, on its own path `/ops-maintenance/break-glass` (`worker/break-glass.ts`, ACA-2928
   w2c): its own Cloudflare Access application (email allow policy kept in Cloudflare), the token verified against the
   team certs and `BREAK_GLASS_ACCESS_AUD` (wrangler `vars`, config not a secret; empty = off, 503; bad token 403), only
   while the API health check fails; the end time is still required (at most 8 hours); a journal entry carries it to
   the trail when the API answers (`maintenance.break_glass_on`). OFF always needs the API.
   Exception: Status email (Ops > Platform > Status email, ACA-2938) calls `POST /api/support/operator/status-notice/*`
   through `lib/status-notice-api.ts` (the same step-up transport), not a generated hook: the two endpoints join the
   generated client at the train's generation step, and the screen moves to the hooks then.
4. Writes (later modules) carry an idempotency key and a reason, and are audited server-side.
5. Every string through `@academorix/i18n` (`ops.*`, en / ar / ru); logical `ms-`/`pe-` classes.
   Exception: the Website section keeps its own typed en + ar bundles (`lib/website/i18n.ts` and
   `lib/website/*-strings.ts`; the sidebar labels stay in the shared catalogue); Russian falls back to English.
   Languages: page-level status (Pages board, page detail, activity, overview) covers the FIFTEEN site languages
   (`lib/website/site-languages.ts`, from `WEBSITE_LOCALES` in `@academorix/api`): a row shows English, Arabic
   and Russian as chips and the other twelve behind "12 more languages" (a popover, with Beta marks). The words
   an operator writes for the site (promotions, status notes, providers, header labels) stay en / ar / ru
   (`WORDING_LOCALES` in `values.ts`); every other language shows the English words.
   Why: about 3,600 lines of words written by several people at once, and the languages job is deferred by the
   owner. They move into the shared catalogues (and gain Russian) with that job; do not start a second pattern
   for any other Ops screen.
6. Navigation lives in `src/functions/nav.function.ts` (sections, items, the roster capability that shows each). A new
   module is one entry there plus its screen in `app.tsx`; never hard-code a link list in the shell.
7. Sign-in has no sign-up, magic link or social buttons (they cannot give an `ops.` session through the
   Worker's cookie proxy). It is a passkey, or a work-email code typed here (`POST /api/auth/operator-sign-in/request`,
   then `POST /api/auth/operator-sign-in/code`, both bound to this tab by a verifier whose SHA-256 is the request's
   challenge); a password is refused by the server (identity `operator-sign-in.ts`). The email's button opens
   `/sign-in/link#t=<token>` (`screens/sign-in-link.tsx`): the page reads the fragment once, clears it with
   `history.replaceState` before any request, and finishes with `POST /api/auth/operator-sign-in/link` and the same
   tab's verifier; another browser gets "type the code there". A code is sent once (`lib/submit-guard.ts`); a
   closed passkey prompt falls back to the emailed code. The roster and second-factor decisions stay server-side (`lib/access.ts` only
   presents `GET /support/session`). Never store, log or put a password, code, token or invite code in
   storage, a URL or a query key. The emailed code, the link, the invite by email and an operator with no password
   turning two-step on all sit behind the platform flag `identity.operatorSignIn` (ACA-777; ON everywhere from day 1,
   ACA-1976, a platform kill switch): with it off the three `operator-sign-in` routes answer 404, the invite answers `support_operator_invite_is_off`, a password
   is no longer refused from this origin, and a passkey still signs in.
8. Second-factor enrolment (`components/two-step-setup.tsx`) uses the identity client only
   (`/api/auth/two-factor/*`, `/api/auth/passkey/*`). The TOTP secret, its link and the backup codes stay
   in component state: never storage, a URL, a log, a query key or an analytics event. The QR code is drawn
   locally (`lib/qr.ts`, no dependency); it is never requested from a service.
   The gate (`screens/access.tsx`) first reads `GET /identity/me/security`: an account that already has a
   passkey or an authenticator gets "Confirm it's you" (`components/confirm-factor.tsx`: a code goes to
   `POST /identity/me/step-up`, which verifies it and upgrades the session; a passkey is one real assertion,
   whose prompt opens by itself, with a plain button when the browser wants a click); set-up is offered only
   when the account has none. Set-up never signs the operator out: an account with no password starts the
   authenticator without one, and the session is upgraded in place by the authenticator's first code (identity
   stamps it) or by one assertion with the new passkey (a registration alone upgrades nothing). Every sign-out
   goes through `lib/session.ts` `endSession` (server, then the cache, then `/sign-in`).
9. The dashboard shows only what the operator API returns; a number it does not give is not invented.
10. Website screens (`screens/website/**`), what differs from the other Ops screens and why:
    - A finished write raises a success toast (`toastDone`). A failed write shows the server's reason in
      place (`WriteError`: under the form or in the dialog body) and raises the danger toast once per
      failure (`toastFailed`), so a failure under a long form is not missed. This is the one place a
      result is shown twice: the toast says it, the inline text keeps it.
    - A link out of Ops is `ExternalLink` (`content-parts.tsx`): new tab, `rel="noopener noreferrer"`, the
      arrow mark and "(opens in a new tab)" in the name. Never a bare `target="_blank"` or `window.open`
      without the words (`lib/website/screen-rules.test.ts` holds this).
    - A notice in a page, section or dialog is `StatusNote` (or HeroUI `Alert` when it must be a
      `role="alert"` with a list or an action inside); never a div tinted with a `-soft` background. A
      `-soft` tint is for chips and for the removed and added lines of a diff only.
    - Loading, empty, error and confirm dialogs use the shared `Loading`, `Empty`, `LoadError` and
      `ReasonDialog` (`@/ui`) where they fit. `FrameEmpty`, `FrameError`, `QueryGate` and `ActionDialog`
      (`screens/website/ui.tsx`) stay for what the shared ones cannot say (a title with a sentence, "what
      did not load", the server's line, a Health link, an optional or absent reason, a step-up note, the
      Website words). A new Website screen uses them and does not add a third set.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Academy name, address (slug), plan, usage counts, country, created | support → tenancy (read) | operator reads logged |
| Academy owners (academy page) | support → iam / identity (read) | name + masked email only (`o•••@domain`); used for "resend invite" |
| Operator notes, action reasons | support `operator_tenant_log` | operators only; free text — never paste member or child data |
| Verification review cases (17.5): case / academy ids, purpose, country, status, reason codes, attempts, decisions + reviewer notes | verification (read + decide) | `verification_review` reviewers only; ids and codes, never a name, document or image; each case read is audited; notes reviewer-only, never audited; not cached (`gcTime: 0`) |
| Requirement reviews (ACA-2444): requirement / academy ids, document kind, requester, state, masked reference (last 4), history with academy and reviewer reasons, the reviewer's openings count | verification `/verification/review/requirements*` (read, open, reveal, decide) | `verification_review` reviewers only; a document opens only through a link signed for 5 minutes per opening (recorded in the academy's audit log and the trail before it is returned; never stored, cached or put in the address); a full reference only on reveal (step-up + reason; held in the panel's state until it closes, the value never logged); decisions step-up + reason; the item read is audited and not cached (`gcTime: 0`); the address carries the requirement id only |
| Academy Stripe balance + recent payouts (20.19): amounts, statuses, dates, masked `po_…` / `acct_…` | support → commerce → Stripe (read, on demand) | roster `support` only; no bank account or destination; each read is an operator-trail row; not cached (`gcTime: 0`) |
| Status email (ACA-2938): the chosen text, service, times, audience (all or academy ids), the owner's approval reference, the reason; the filled texts shown in the preview | support `status-notice/*` → notifications `sendStatusNotice` (owners and admins of each academy, one email each) | roster `support` sends; the words are the owner-approved texts only (no free text, no name); the operator trail keeps counts only (academies, people, sent, not sent, skipped), never an address, a name or an academy; nothing is cached |
| Maintenance switch (ACA-2928): on / off, end time, reason, the operator's name (or the email the break-glass Access application let in when the API was down), automatic streak, journal entries | KV namespace `MAINTENANCE` (shared with the edge Worker; manual key expires a minute after its end, journal entries after 30 days or once in the trail), operator trail `maintenance.*` | roster `support` writes; every operator reads; the reason is free text — never paste member or child data; no member, academy or child data is stored |
| Operator session | host-only `__Host-ops.*` cookies set by the Worker | the page never holds the token; the only browser storage is the language and light / dark choice, plus, while signing in, the request's verifier and address in this tab's session storage (ten minutes; removed on sign-in or "Change email"; never the code) |
| Support inbox (ACA-505): ticket preview, thread bodies (member free text), academy id, app version, locale | support (read + reply / resolve) | roster `support` only; the member is notified by id, never the body; thread not cached (`gcTime: 0`) |
| Operator roster + trail (ACA-505): operator names, user ids, capabilities, action reasons | support `operator_roster*`, `operator_tenant_log` | roster `roster` only; platform-wide actions (flags, banner, releases) have no academy |
| Website control (Ops > Website): promotion words and schedules, price catalogue versions, page / provider statuses, redirects, approval reasons, operator ids in the activity trail | `services/sites/website` (`/website/operator/*`), content from the content engine | roster `website` (writes; reads are open to every operator); no member, child or payment data; reasons are free text — never paste member or child data; catalogue prices are integer minor units; every write is audited server-side; the page keeps nothing in storage |
| Platform settings (ACA-1541): the values of the platform-scope settings (switches, numbers, choices, support addresses and chat ids, provider hosts, the status message), who changed each, when and why | `services/platform/settings` (`GET /settings/effective?scope=platform`, `PUT /settings/values`, `POST /settings/values/reset`; history in `global_history`, read through `GET /support/operator/change-history`) | every operator reads; a write needs roster `platform_config`, a fresh second factor and a reason (free text — never paste member or child data); no secret is shown or written here (a secret key is never drawn as a control); values are public settings only; operator names from identity per request; the page keeps nothing in storage and the history is not cached across mounts |
| Starter policy texts (move 6): the draft and approved versions of the academies' starter terms, refund and privacy templates, change notes, counsel's name and a reference, operator names | `services/platform/tenancy` (`starter_policy_versions`) through `GET/PUT/POST /support/operator/starter-policies*` (gated in `support`: `ops-starter-policies.ts`) | every operator reads; writes need roster `platform_config`, a fresh second factor and a reason (free text — never paste member or child data); counsel approves outside Ops and a different operator than the last editor records it; the trail holds kind, version and note, never the text; the page keeps nothing in storage |
| Tours (Ops > Tours): the words (English and Arabic), picture names (brand illustrations, no words), scene and spotlight keys, audience roles, order and on / off of the console stories, mobile stories, What's new and the welcome tour, and the reason an operator typed | `services/academorix/assistant` (`assistant_platform_guides`, `/assistant/operator/guides*`) | every operator reads; roster `platform_config` writes with a fresh second factor; no member, child or payment data: platform wording only, so a reason never holds a name; every write is in the operator trail with field names only; the code catalogues stay the seed and the fallback (a reset deletes the saved copy); the page keeps nothing in storage |
| Assistant apps (Ops > AI > Assistant apps, ACA-2746): the client ids of blocked outside assistant apps, the operator's reason and user id, the time | `services/academorix/assistant` (`assistant_ai_client_blocks`, `/assistant/operator/ai-clients/*`) | every operator reads; roster `platform_config` blocks and unblocks with a fresh second factor and a reason; no member, child or academy data (an app's id is not a person); each change is in the operator trail with the client id and the reason; the page keeps nothing in storage |
| Platform default notification wording (Ops > Notification wording): notification key, language, channel, the text with its `{{placeholders}}` (a title and a message), version, status (draft / published / withdrawn), change note, who edited and who published, when | `services/platform/notifications` (`platform_copy_versions`; read and written through `GET` / `POST /support/operator/notification-copy*`); the operator trail in `services/platform/support` | every operator reads; a write needs roster `platform_config`, a fresh second factor and a reason (free text, 10 to 500 characters — never paste member or child data); the text is a template with placeholders only, no member, child or academy data, and the previews use fixed sample values; a channel fixed by the privacy rules (safety emails, safety texts) is never editable; the trail and audit hold key, language, channel, version and the note, never the text; operator names from identity per request; the page keeps nothing in storage and does not cache across mounts |
| Academy invites (invite-only sign-up): founder email, operator note, issuing operator id, state, expiry | support → tenancy `academy_invites` (read, issue, revoke) | roster `support` only; the code is shown once on issue and never stored, logged, cached (`gcTime: 0`) or put in a URL; the note is free text — never paste member or child data |
| Academy add-ons (ACA-2501): which catalogue add-ons run, since when, their source (purchase, Ops grant, contract, trial) and end; the operator id of a grant; the grant or end reason | support `GET /support/operator/tenants/:id/add-ons`, `POST …/add-ons/:addOn/grant` and `/end` → tenancy `tenant_add_ons` | every operator reads; a grant or end needs roster `billing`, a fresh second factor and a reason (free text — never paste member or child data); ids, a source word and dates only, no price; every write is in the academy's audit log and the operator trail; the page keeps nothing in storage |
| Ops assistant (ACA-1048): the operator's question, the chosen academy's name / status / plan / trial end, the AI reply and suggested actions | support `POST /support/operator/assistant` → ai `generatePlatform` (operator bucket, no tools) | every operator (flag `ai.operator.assist`); a question naming health, injury or safeguarding is refused before any model call; PII is redacted before the model; nothing is stored (page state only, the call is metered as counts); a suggestion runs only on the operator's confirm, through the action's own endpoint (reason, roster capability, step-up, audit) |
