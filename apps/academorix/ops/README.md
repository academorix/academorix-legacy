# Academorix Ops

The staff console on `ops.academorix.com` (ADR-0015, row 20.19). Vite + React Router SPA with HeroUI /
HeroUI Pro, served by a Worker that proxies `/api/*` to the Encore API and keeps the operator session in
host-only `__Host-ops.*` cookies.

```bash
pnpm --filter @academorix/ops dev       # http://localhost:3300, /api → VITE_API_URL or localhost:4000
pnpm --filter @academorix/ops build     # dist/, then `wrangler deploy [--env staging]`
```

Access: an account on the support operator roster (spec 046) that signed in with two-step verification or
a passkey. Anyone else sees "not on the roster" / "second factor required" with what to do next; the
server refuses regardless.

## Sign-in (`src/screens/sign-in.tsx`, `src/functions/passwordless.function.ts`, `access.tsx`)

Ops is passwordless: the server refuses a password, a reset and a magic link from this origin
(`OPS_IS_PASSWORDLESS`, identity `operator-sign-in.ts`). Email first, then:

1. **Emailed code.** "Send me a code" makes a random verifier (kept in this tab's session storage for ten
   minutes) and calls `identity.requestOperatorSignIn({ email, challenge })` with its SHA-256 (base64url).
   The answer is the same for every address. The six-digit code is typed here and sent with the verifier
   to `identity.operatorSignInWithCode`; a wrong, expired, voided (five wrong tries) or other-browser code
   each has its own line. "Send a new code" waits out the server's resend cooldown. The session this makes
   has no second factor yet: the access screen asks for one.
2. **Passkey**, at any step: "Use a passkey" (with the email once typed, otherwise discoverable), and the
   browser's passkey autofill on the email field. A passkey sign-in is itself the second factor.
3. **Second factor, inside the flow.** A sign-in that answers `two_factor_required` gets the six-digit
   authenticator code, or "use a backup code instead".
5. **Signed in but not allowed.** `GET /support/session` decides: not on the roster → "not on the operator
   roster" (sign out, or ask a roster admin); on the roster without a second factor → the operator sets one
   up **on this screen** (an operator usually belongs to no academy, so the console's `/me/security` is out
   of reach): "Use an authenticator app" (confirm password → `enrollTwoFactor` → QR code drawn in the page by
   `lib/qr.ts` + the setup key → six-digit code → `confirmTwoFactor` → backup codes shown once with copy /
   download and an "I saved these codes" step) or "Add a passkey" (`registerPasskey`; the relying-party id
   is `academorix.com` and Better Auth takes the request's `Origin`, which the Worker forwards, so `ops.` and
   `staging.ops.` work; the button is off when the browser has no WebAuthn). Both go through this origin's
   `/api/auth/*` proxy and the operator's own session, which need no academy. The server counts a second
   factor only when it is used at sign-in (`second-factor.ts`), so the last step signs the operator out to
   sign in with it, then lands on the dashboard. The secret, link and backup codes live in component state
   only.
6. **Session ended.** A session that disappears mid-use shows "Your session expired" on the sign-in; an
   explicit sign-out shows "You signed out". A failed sign-out is reported (toast), never ignored.

Left out on purpose: **sign-up** (operators are added to the roster by Academorix), **"Email me a link"**
and **Google / Apple**. Both would finish on the API origin (the link's verify URL, the OAuth callback),
where the session cookie is not the host-only `__Host-ops.*` cookie the Worker proxy rewrites, so they
cannot produce an `ops.` session without backend and OAuth-redirect configuration this app cannot see.
(A magic link is also not a second factor.)

## Shell (`src/components/app-shell/app-shell.tsx`, `src/functions/nav.function.ts`)

A HeroUI Pro `AppLayout` + `Sidebar`: collapsible (icon rail) on desktop, a drawer under 768px, in RTL on
the start side. `lib/nav.ts` is the one list of sections and items (Overview, Academies, Revenue, Platform,
Support, Administration), each item with the roster capability that shows it (`support`: Academy invites,
Support inbox; `roster`: Operators, Operator trail) — presentation only. The same list drives the router,
the breadcrumb and the tab title. The foot of the sidebar shows the operator's roster capabilities and
sign-out; the top bar has the breadcrumb, a slot for page actions (`<PageActions>` portals into it), the
light / dark switch (kept on this browser) and the language menu. Every previous route and deep link still
resolves; `/` is now the dashboard (it used to redirect to `/tenants`).

## Dashboard (`src/screens/dashboard.tsx`, `src/functions/dashboard.function.ts`)

Only data the operator API already returns; every block has its own skeleton, empty and error state.

| Block | Source |
| --- | --- |
| Headline tiles: academies, in trial (and ending within 7 days), setting up, leads (and trials in use), MRR (and paying) | `useOperatorTenants`, `useOperatorSubscriptions` (summary), `useOperatorLeads` |
| Open academy invites (and expiring within 7 days) — `support` only | `useOperatorAcademyInvites` |
| Needs attention: suspended, past due, read-only, trial ended / ending within 7 days, in setup over 7 days, cancelling at period end; failed deliveries / jobs, overdue queue, maintenance, failed review seed | tenants + subscriptions + `useOperatorHealth` |
| Platform health: status, open requests, overdue deliveries, platform flag overrides, environment, last check | `useOperatorHealth`, `useOperatorFlags` |
| Academies by status and plan (bar chart + the same numbers as text) | tenants + subscriptions |
| Open an academy (search by name or address) | tenants |
| Recent operator activity — `roster` only | `useOperatorTrail` |

Quick actions: issue an academy invite (`support`), open the academies; refresh sits in the top bar.
Modules shipped (feedback #62): **Academies** (`GET /support/operator/tenants`: segment, plan, usage
vs limits, country, created) → **academy page** (`GET /support/operator/tenants/:id`: overview, owners as
name + masked email, plan & subscription, usage, Academorix Pay, open support access, flag overrides,
notes + audit trail) with actions — extend trial, change plan, apply credit, suspend / reinstate, resend
owner invite (verification email), **request support access** (the owners decide; never silent
impersonation), flag override; **Subscriptions & revenue** (MRR / ARR, trials ending, past due,
cancelling, churned); **Payments** (Connect state, 30-day application fees, open disputes; the academy
page reads the live Stripe balance and recent payouts on demand through
`GET /support/operator/tenants/:id/payments` — roster `support`, each read in the operator trail); **Leads**
(signed up, not paying, by stage); **Flags and limits** (catalogue + platform overrides, plan limits);
**Announcements** (the platform status: a console banner, or maintenance); **Health** (deploy,
delivery / job failures, backlog, open requests). Every write carries a reason and is audited.

Deploy: `pnpm academorix deploy frontends staging operator` (CI: frontends.yml, target `operator`).
The zone's `*/*` console route wins over a Custom Domain, so `ops.` / `staging.ops.` each need a
no-Worker `<host>/*` route (docs: reference "Cloudflare route exclusions").
