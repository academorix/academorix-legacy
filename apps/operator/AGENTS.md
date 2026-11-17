# apps/operator — agent guide

Read ADR-0015 (`docs/adr/0015-ops-console.md`) and `docs/standards/ui.md` first.

1. The page calls only its own origin (`/api/*`); never an API origin, a token or a tenant in the page.
2. Access is the server's answer (`GET /support/session`: `operator` + `operatorFactor`); never decide it here.
3. Data comes from `@academorix/api/react` hooks over `/support/operator/*`; a new module adds an
   owner-side `/internal/ops/<service>/*` endpoint and a gated route in `support`, never a direct call.
   Exception: identity review (17.5) calls `/verification/review/*`, which gate themselves
   (Operator Flag + second factor + roster capability `verification_review`, else `not_found`).
   Exception: Website control (Ops > Website) calls `/website/operator/*` directly, through the
   `@academorix/api/react` hooks (`"website"` in the `services` list of `lib/backend.ts`); those routes gate
   themselves (Operator Flag + second factor + roster capability `website`, step-up on writes, else
   `not_found`: `services/platform/website/authority.ts`).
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
6. Navigation lives in `src/lib/nav.ts` (sections, items, the roster capability that shows each). A new
   module is one entry there plus its screen in `app.tsx`; never hard-code a link list in the shell.
7. Sign-in has no sign-up, magic link or social buttons (they cannot give an `ops.` session through the
   Worker's cookie proxy). The roster and second-factor decisions stay server-side (`lib/access.ts` only
   presents `GET /support/session`). Never store, log or put a password, code, token or invite code in
   storage, a URL or a query key.
8. Second-factor enrolment (`components/two-step-setup.tsx`) uses the identity client only
   (`/api/auth/two-factor/*`, `/api/auth/passkey/*`). The TOTP secret, its link and the backup codes stay
   in component state: never storage, a URL, a log, a query key or an analytics event. The QR code is drawn
   locally (`lib/qr.ts`, no dependency); it is never requested from a service.
   The gate (`screens/access.tsx`) first reads `GET /identity/me/security`: an account that already has a
   passkey or an authenticator gets "Confirm it's you" (`components/confirm-factor.tsx`: a code goes to
   `POST /identity/me/step-up`, which verifies it and upgrades the session; a passkey is a sign-in with it);
   set-up is offered only when the account has none.
9. The dashboard shows only what the operator API returns; a number it does not give is not invented.

## What it is, run and verify

The staff console on `ops.academorix.com` (ADR-0015): a Vite 7 + React 19 + React Router SPA with HeroUI and
HeroUI Pro, served by a Worker (`worker/`) that proxies `/api/*` to the Encore API and keeps the operator
session in host-only cookies. Detail: `README.md`.

```bash
pnpm --filter @academorix/operator dev         # Vite on :3300
pnpm --filter @academorix/operator typecheck
pnpm --filter @academorix/operator lint        # oxlint plus pickers, cursors, RTL, query keys, illustrations
pnpm --filter @academorix/operator test        # worker and src/lib node:test files
pnpm --filter @academorix/operator build
```

## Root rules, UI, hooks, ownership

- Read `/AGENTS.md` first. Rules 1 (hooks only, never `fetch`; item 3 above names the hooks' source), 3
  (money in minor units), 8 (no secrets), 9 (git and CI), 10 (tenant and scope from the session) and 11
  (one UI) apply.
- UI: `docs/standards/ui.md` is mandatory. The operator PII table below is this app's own; the root table
  is in `/AGENTS.md`, never copied.
- Ownership: the website control (the editable price catalogue, the site's switches) belongs to the landing
  revamp lane; change those screens only with it. The other Ops screens go through the build lane.
- A screen that shows a person's data gets its PII row below in the same change.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Academy name, address (slug), plan, usage counts, country, created | support → tenancy (read) | operator reads logged |
| Academy owners (academy page) | support → iam / identity (read) | name + masked email only (`o•••@domain`); used for "resend invite" |
| Operator notes, action reasons | support `operator_tenant_log` | operators only; free text — never paste member or child data |
| Verification review cases (17.5): case / academy ids, purpose, country, status, reason codes, attempts, decisions + reviewer notes | verification (read + decide) | `verification_review` reviewers only; ids and codes, never a name, document or image; each case read is audited; notes reviewer-only, never audited; not cached (`gcTime: 0`) |
| Academy Stripe balance + recent payouts (20.19): amounts, statuses, dates, masked `po_…` / `acct_…` | support → commerce → Stripe (read, on demand) | roster `support` only; no bank account or destination; each read is an operator-trail row; not cached (`gcTime: 0`) |
| Operator session | host-only `__Host-ops.*` cookies set by the Worker | the page never holds the token; the only browser storage is the language and light / dark choice |
| Support inbox (ACA-505): ticket preview, thread bodies (member free text), academy id, app version, locale | support (read + reply / resolve) | roster `support` only; the member is notified by id, never the body; thread not cached (`gcTime: 0`) |
| Operator roster + trail (ACA-505): operator names, user ids, capabilities, action reasons | support `operator_roster*`, `operator_tenant_log` | roster `roster` only; platform-wide actions (flags, banner, releases) have no academy |
| Website control (Ops > Website): promotion words and schedules, price catalogue versions, page / provider statuses, redirects, approval reasons, operator ids in the activity trail | `services/platform/website` (`/website/operator/*`), content from the content engine | roster `website` (writes; reads are open to every operator); no member, child or payment data; reasons are free text — never paste member or child data; catalogue prices are integer minor units; every write is audited server-side; the page keeps nothing in storage |
| Academy invites (invite-only sign-up): founder email, operator note, issuing operator id, state, expiry | support → tenancy `academy_invites` (read, issue, revoke) | roster `support` only; the code is shown once on issue and never stored, logged, cached (`gcTime: 0`) or put in a URL; the note is free text — never paste member or child data |
| AI feedback review | support → assistant (read) | counts per capability, model and verdict across academies; inside a support session for one academy it also shows rated-down draft text and the asker's note (free text, may hold member data), each read audited; never exported, not cached |
