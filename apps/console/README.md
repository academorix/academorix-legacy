# @academorix/console

The academy console: a Vite + React Router 7 + Refine SPA (HeroUI v3), served as static assets
from Cloudflare at `app.academorix.com` (`wrangler.jsonc`, not deployed yet).

```bash
pnpm --filter @academorix/console dev         # http://localhost:3200 (fixture mode)
pnpm --filter @academorix/console typecheck
pnpm --filter @academorix/console lint        # oxlint + check-pickers + check-rtl
pnpm --filter @academorix/e2e exec playwright test --project=console   # E2E_CONSOLE_DEV=1 for vite dev
```

## Run modes

| Mode                  | How                                                                                | What answers                                                                                                                                                                                       |
| --------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| fixture (default)     | nothing to set                                                                     | the in-memory fixture adapter (`@academorix/api/fixtures`): the Elite Sports Academy demo, demo accounts, any password. Data resets on every full page load.                                       |
| http (development)    | `VITE_API_MODE=http VITE_API_URL=http://localhost:4000`                            | the Encore backend (`encore run`) for mapped services; Better Auth's HttpOnly session cookie on the API origin. Unmapped methods still run on a fixture as the same person (the "fixture shadow"). |
| **staging / production** | `VITE_APP_ENV=staging` or `production` (+ `VITE_API_MODE=http` and `VITE_API_URL`) | the Encore backend only. **Never demo data**: see "No demo data in staging / production".                                                                                                          |

Screens only use the hooks from `@academorix/api/react`; `src/lib/api.ts` picks the adapter
(`installBackend()`, awaited in `main.tsx` before the first render).

## No demo data in staging / production

`VITE_APP_ENV=staging|production` builds are **strict**:

- `vite.config.ts` refuses to build one without `VITE_API_MODE=http` and `VITE_API_URL`, and sets
  `__FIXTURES__ = false`. Every dynamic import of the fixture world (`src/lib/fixtures.ts`: the
  demo adapter, the demo identity, the demo workspaces) is then dead code: **the bundle carries none
  of it** (about 340 KiB gzip less on the first load; `node ci/scripts/console-bundle-budget.mjs`).
- The http client is `strict` (`createHttpClient({ strict: true })`): a method with no endpoint yet
  rejects with `NotAvailableError` instead of falling back to a fixture. Screens show a
  "Coming soon / not available yet" note (`ErrorNote`), never sample rows. Nothing is retried.
- A build that slipped through without an API origin renders a configuration error page
  (`AppRoot`), not the demo.
- Check a built bundle: `grep -l "reem@elite.academy" apps/console/dist/assets/*.js` finds nothing.

## Module flags ("Coming soon")

`MODULE_FLAGS` in `@academorix/api` (`packages/api/src/flags.ts`) is the one coded list of product
modules. `pilot: true` modules are on in staging and production; **development shows everything**.
Console routes map to modules in `src/lib/modules.ts` (first matching prefix wins).

A module that is off:

- is **not listed** in the sidebar or ⌘K (`useCanOpen`), nor in the settings sidebar;
- shows the shared "Coming soon" page (`components/dashboard/coming-soon.tsx`) when opened by link
  (`RouteGate`), whatever the role.

Flip one without a code change: `VITE_MODULES_ON=payroll,expenses` / `VITE_MODULES_OFF=athletes`
(comma lists of module keys; `off` wins). Unknown keys are ignored.

Pilot set (2026-09-30, LAUNCH-PLAN §0): structure, regions, seasons, sports, facilities, athletes,
families, documents, teams, rosters, enrollment (leads, registrations, waitlist, offers), schedule
and matches, attendance registers, goals & assessments, medical status, incidents, safe pickup
settings, invoices, orders / payments / refunds, memberships, announcements and the delivery log.
Off until wired: staff and coaches (no staff endpoint yet), studio, competition, wearables,
payroll, expenses, finance overview and commerce ops (returns, disputes, cases, wallets,
discounts, payment plans), front desk, messaging threads, reports, trials, private sessions,
attendance analytics, pathways, awards, performance, safeguarding cases, credentials, consents
report, access log, emergency alerts, global ID links, facility bookings.

## Settings

- **Plan** (`/settings/plan`) reads the academy's real plan: `GET /tenancy/plan` (`tenant_plans`,
  limits from `packages/domain/src/academy-plans.ts`). Owner only (`settings.billing.manage`), as
  is **Billing**, which is "Coming soon".
- **Users & access** (`/settings/users`) lists and edits grants through the iam service
  (`GET/POST/PATCH /iam/grants`, `PUT /iam/grants/:id/revoke`; client methods `accessGrants`,
  `giveAccessGrant`, `changeAccessGrant`, `revokeAccessGrant`). A grant's role and place are fixed
  once given: revoke and give a new one. Inviting staff by email is "Coming soon" (no backend
  endpoint yet).
- Controls that saved values nothing reads are gone or say "Coming soon": Security, Billing, Data &
  privacy, API keys and webhooks, the Stripe connect drawer, custom domains, units and ID formats.

## Self-serve sign-up (`/sign-up`)

Public, beside `/sign-in` (`src/routes/sign-up.tsx`, steps in `src/components/signup/`):

1. **Account**: first and last name, work email, and a password (at least 12 characters) or
   "email me a link" (passwordless). `registerAccount` gives the same answer whether or not the
   address already has an account, and it is rate-limited.
2. **Verify email**: "check your inbox" with a resend button.
   - fixture: the link is `/sign-up?verify=<token>&email=…`. `verifyAccount` completes it, and the
     returned session token is adopted (`adoptFixtureSessionToken`, `src/lib/identity.ts`).
   - http: Better Auth's own link verifies the address, signs the browser in and redirects to
     `/sign-up?verified=1`. "I verified on another device" signs in with the password through the
     identity client.
   - dev shortcut, "Open the verification link (demo)": reads the last link "emailed" from the
     fixture outbox or a local backend's `GET /dev/signup-outbox`. A deployed backend answers
     `not_found`, which hides the shortcut.
3. **Academy**: name, sports, country (UAE, KSA, other GCC), starting language, and workspace
   address. The address is prefilled from the name, and a debounced availability check shows
   available, taken (with a suggestion), reserved or invalid. The result is
   `<slug>.academorix.app`. `createAcademy` runs with plan `free`, one idempotency key per attempt.
4. **Done**: a full page load of `/?welcome=1`. On the dashboard the owner sees the onboarding
   checklist.

`?plan=` other than `free` (starter, pro, business, enterprise) shows "This plan starts with a
demo", which links to `${VITE_LANDING_URL}/demo?plan=<id>`. A missing `?plan` means Free.

The console session (`src/lib/console-session.tsx`) leaves `/sign-up` alone. Until the academy
exists, the account has no console role, so the page never goes through `signIn`.

**Fixture persistence.** `createAcademy` hands the new academy's spec to `onAcademyCreated`,
which stores it in localStorage (`academorix.console.fixture-academy`). Every load after that
rebuilds the fixture on a blank world: the new academy, one branch and the owner, on the Free
plan (5 athletes, 1 branch, 1 staff login). Signing out clears it, so the demo academy comes
back.

**Plan limits.** A write refused by the plan (`isPlanLimitError`) shows an upgrade prompt in
place of the plain error. Every `CreateFlow` does this, including "Register athlete" and "Add
branch". The prompt links to `/settings/plan` and the landing's `/pricing`.

## Signed-in hint cookie (`amx_signed_in`)

`src/lib/signed-in-hint.ts`. The landing (academorix.com) reads it to show "Open console" in
place of "Sign in". **It only reads it, and the cookie grants nothing.** The real session is
Better Auth's HttpOnly cookie on the API origin.

| Attribute | Value                                                                                      |
| --------- | ------------------------------------------------------------------------------------------ |
| value     | `1` (nothing secret)                                                                       |
| Path      | `/`                                                                                        |
| Max-Age   | `2592000` (30 days, the Better Auth session)                                               |
| SameSite  | `Lax`                                                                                      |
| Secure    | when the page is served over `https:`                                                      |
| Domain    | `VITE_COOKIE_DOMAIN` (`.academorix.com` in production). Unset means host-only (localhost). |
| HttpOnly  | no, because it is set from JS                                                              |

It is **set** when the console session becomes ready, which covers sign-in and the first load
after sign-up. It is **cleared** on sign-out and when the session expires (`unauthenticated` / 401).
`hintCookie(opts)` is the pure builder.

## Environment (build time, none secret)

| Variable             | Purpose                                                                                 | Staging / production                 |
| -------------------- | --------------------------------------------------------------------------------------- | ------------------------------------ |
| `VITE_APP_ENV`       | `development` (default), `staging` or `production`: strict, no fixtures, pilot modules  | `staging` / `production`             |
| `VITE_API_MODE`      | `fixture` (default in development) or `http`                                            | `http` (required)                    |
| `VITE_API_URL`       | Encore API origin                                                                       | the API origin (required)            |
| `VITE_API_SERVICES`  | optional: which mapped services go over http (development only in practice)             |                                      |
| `VITE_MODULES_ON`    | optional: module keys to force on                                                       |                                      |
| `VITE_MODULES_OFF`   | optional: module keys to force off                                                      |                                      |
| `VITE_COOKIE_DOMAIN` | Domain of the `amx_signed_in` hint cookie                                               | `.academorix.com`                    |
| `VITE_LANDING_URL`   | landing origin for "Book a demo", pricing and legal links                               | `https://academorix.com`             |
| `VITE_POSTHOG_KEY`   | product analytics (only after consent)                                                  | set by a human                       |
| `VITE_POSTHOG_HOST`  | PostHog host                                                                            |                                      |

Staging build (Cloudflare preview; the API origin is the Encore Cloud staging URL):

```bash
VITE_APP_ENV=staging VITE_API_MODE=http VITE_API_URL=https://<staging api origin> \
VITE_COOKIE_DOMAIN=.academorix.com VITE_LANDING_URL=https://<landing preview or academorix.com> \
pnpm --filter @academorix/console build
```

Production build:

```bash
VITE_APP_ENV=production VITE_API_MODE=http VITE_API_URL=https://api.academorix.com \
VITE_COOKIE_DOMAIN=.academorix.com VITE_LANDING_URL=https://academorix.com \
pnpm --filter @academorix/console build
```

The API's CORS list (`services/encore.app`) and Better Auth's trusted origins must include the
console origin, or sign-in fails in the browser.

A human then runs `wrangler deploy`. The route in `wrangler.jsonc` binds `app.academorix.com` as a
custom domain.
