# Testing plan

How Academorix is verified against the **real backend**. The apps have no fixture mode: the console and the
mobile app talk only to the API (`APP_ENV` = `development` | `staging` | `production`). The demo data lives in the
backend's demo world: locally `POST /dev/seed-world` (open, local and the Encore development environment only), and
on staging the key-protected `POST /ops/seed-demo` (owner decision 2026-10-04 — see `apps/academorix/help/src/internal/runbooks/staging.md`). Every persona
and account: `apps/academorix/help/src/internal/standards/demo-accounts.md`.

## Environments

| | development | staging |
| --- | --- | --- |
| Backend | local `cd services && encore run` on `:4000`, seeded (Elite Sports Academy + Ace Tennis Club) | Encore Cloud staging (deployed since 2026-10-14, `apps/academorix/help/src/internal/runbooks/ci-fallback.md`); the AWS me-central-1 `staging-aws` environment is not deployed yet (`cbc6fc6270:docs/history/HANDOVER.md`) |
| Console | `:3200` (dev server) | `staging.console.academorix.com` |
| Landing | `:3000` | Worker preview |
| Mobile | iPhone 17 Pro simulator, Metro `:8082`, API `http://localhost:4000` | EAS `preview` build on a device |
| Demo data | yes, from the seed | **yes — the full demo world** (owner decision 2026-10-04), loaded with `pnpm academorix deploy seed-env staging` (same world on dev and previews); password accounts for every persona, password from Infisical `DemoAccountPassword` |
| Dev hooks (`/dev/sign-in`, `/dev/signup-outbox`) | yes, local cloud only | no |
| Dev tools (`/dev/demo-accounts`, `/auth/dev/seed-sign-in`, seed accounts only) | local, dev, previews, staging behind Cloudflare Access | no |
| Stripe | test keys | test keys |

The journey suites that need the dev hooks (`/dev/sign-in`, the signup outbox) run on **development only** and skip
themselves elsewhere. Staging has the same demo world, so every persona can be signed in with its password (UI
journeys with `ACADEMORIX_DEMO_PASSWORD` set to the Infisical `DemoAccountPassword` value in your shell — never in a
file) plus the device-only checklist.

A staging database seeded before a service existed has that service empty: `pnpm academorix deploy seed-env staging --top-up`
(or `staging-aws`) fills the Elite community, one analysed match and the website promotions without a reset or any change to what
exists (`apps/academorix/help/src/internal/runbooks/staging.md`, "Top-up"). Run it, not a reset, before testing those areas.

## Credentials

No credential is in a test, a flow or a fixture. After `encore run`, load the seed once with a password of your
choice (12+ characters) from your shell:

```bash
export ACADEMORIX_DEMO_PASSWORD='…'
pnpm --filter @academorix/backend seed:dev
```

- **Who exists:** `GET /dev/demo-accounts` (local, and dev / previews / staging behind Cloudflare Access) lists the seeded people; the sign-in screens and the Dev tools drawer render that list.
  Maestro picks the account from it by name.
- **Password:** the suites read `ACADEMORIX_DEMO_PASSWORD` (Playwright) or `-e DEMO_PASSWORD="$ACADEMORIX_DEMO_PASSWORD"`
  (Maestro). Missing, against a LOCAL API only (localhost / 127.0.0.1 / [::1]): the Playwright console and journey
  setups sign the personas in through the passwordless `POST /dev/sign-in` and the console's own "Open in console"
  hand-off (`apps/academorix/journeys/src/__tests__/support/dev-session.ts`), so the browser holds the normal cookie session; specs about the
  password form itself skip. Against any other API nothing is minted and the persona journeys skip.
- **Other env:** `E2E_CONSOLE_URL` (default `http://localhost:3200`), `E2E_API_URL` (default `http://localhost:4000`).
- Stripe: the **test** secret key is set on the backend by a human; the mobile build gets `pk_test_…` publishable
  key. Tests only ever type Stripe's published test card 4242 4242 4242 4242.

## Personas

The persona list (names, emails, role grants, surface, what to test) lives in one place: [`apps/academorix/help/src/internal/standards/demo-accounts.md`](../standards/demo-accounts.md), "Sign-in accounts".

## Journeys

### Playwright (`apps/academorix/journeys/src/__tests__/journeys`, project `journeys`)

| Spec | Persona | Journey |
| --- | --- | --- |
| `01-signup-trial` | new founder | sign up → verify (dev outbox) → academy → 15-day trial banner → add team → invite coach (UI) → new academy sees none of Elite's people |
| `02-owner-invoice` | owner | issue invoice → record cash payment → Paid in Finance and in the ledger (API) → dashboard "Collected" moves |
| `03-operations` | owner, front desk | trials board · attendance registers · message thread reaches the parent's inbox · reception check-in · visitor log in/out |
| `04-reports` | owner | dashboard KPIs, `/reports`, attendance analytics, finance overview render real figures; athlete KPI ≤ people total |
| `05-trial-expiry` | new founder | plan page shows Starter 249 / Pro 449 / Business 799 / Enterprise 2,500+, no Free; choosing a plan ends the trial · **expiry → read-only → refused write → choose plan → writes work (fixme)** |
| `06-permissions` | coach, parent, owner in two academies | coach cannot open Finance (UI + API 403); parent sees only own children and invoices, console tells her to use the app; Ace sees nothing of Elite, an Elite id from Ace is `not_found` |
| `07-rtl-smoke` | owner | Arabic/RTL: sign-up, dashboard (sidebar right, KPI strip) and a table page, no horizontal scroll |

### Maestro (`apps/academorix/mobile/__tests__/maestro/journeys`)

`parent-pay-invoice` (Sara: Home → Payments → invoice → Stripe test card → Paid), `coach-message-parent` (Lina:
compose → message a parent; `dev-only`), `account-delete` (Rami; `dev-only`), `athlete-profile` (Zain), `sign-out`. Details and prerequisites in that
folder's `README.md`.

**CI (spec 050).** `apps/academorix/mobile/.eas/workflows/e2e.yml` runs these journeys on a Release simulator
build against staging, on an iPhone 17 Pro and an iPad Pro 13": every journey in `en` then `ar`.
It is started by hand only (`workflow_dispatch`; owner, 2026-10-18: a run on every PR and push is a
paid EAS build and used up the allowance), so run it on the release commit:
`eas workflow:run .eas/workflows/e2e.yml` in `apps/academorix/mobile`. Its `smoke` jobs (the `smoke` tag, PR
only) wait for a PR trigger, so every green run today is the full suite. Sign-in values come from the
EAS `preview` environment (`MAESTRO_DEMO_PASSWORD`, `MAESTRO_EMAIL_*`, secrets) — the flows accept
both the plain `-e` names and the `MAESTRO_` ones. Fallback: the manual GitHub workflow `mobile-e2e`
(`macos-15`, suite `smoke` or `full`; values from Infisical `/ci` over OIDC, repository secrets of
the same names only while the vault is not wired).
**Release gate:** `production.yml` needs a green `e2e` run on the same commit, and a release also
needs a signed [`apps/academorix/help/src/internal/standards/device-checklist.md`](../standards/device-checklist.md); a local
release build follows the same gate by hand ([runbook](mobile-release.md) §4 step 2).

### Still manual or not yet automated

Per-persona journeys not written yet: medical staff (profile, clearance), DSL (open and add a note to a case), pickup
code at the gate, e-signature, expenses and payroll, calendar connect (returns to `/settings/calendar`), Create academy
from Settings → Organization. The existing fixture-era projects (`console`, `landing`, cross-browser) remain for
page-level regressions, now also against the real backend.

## How to run

```bash
# one-time: backend + seed (see Credentials), console dev server on :3200
cd services && encore run                        # terminal 1
pnpm --filter @academorix/console dev            # terminal 2 (port 3200)

# Playwright journeys (starts no servers; needs both of the above)
pnpm --filter @academorix/journeys test:journeys
pnpm --filter @academorix/journeys test:journeys -- 06-permissions     # one spec
pnpm --filter @academorix/journeys typecheck                           # types only

# Other Playwright projects (they build and serve the console / landing themselves)
pnpm academorix e2e console    pnpm academorix e2e landing

# Maestro (iPhone 17 Pro simulator, dev client installed, Metro on :8082)
maestro --device BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1 test \
  -e DEMO_PASSWORD="$ACADEMORIX_DEMO_PASSWORD" apps/academorix/mobile/__tests__/maestro/journeys
```

Writes persist in the local database. Specs use unique names, and sign-up creates a throw-away academy per run, so
reruns work; `parent-pay-invoice` consumes an open invoice, so re-seed (or issue one with `02-owner-invoice`) before a
rerun. Run with `--workers=2` if the local backend is slow.

### Console platform gate (spec 051 1.16, 1.5)

```bash
cd services && encore run                                    # terminal 1, seeded (see Credentials)
ACADEMORIX_DEMO_PASSWORD=… pnpm --filter @academorix/journeys e2e:platform   # builds + serves the console on :4200
```

`platform.test.ts` (shell, preferences, ⌘K, shortcuts, table page size), `platform-a11y.test.ts` (axe on ten
top-level routes × light/dark × LTR/RTL; fails on any critical violation, `A11Y_FAIL_ON_VIOLATION=1` also on serious)
and `platform-rail.test.ts` (rail row names + hover tooltips, EN and AR). Local-only auth origins `:4200` / `:4201`
are trusted by the dev backend (`services/platform/identity/accounts/src/modules/identity/services/better-auth.service.ts`, `services/encore.app`) so the preview build can
sign in. `E2E_CONSOLE_DEV=1` serves `vite dev` on :4201 instead (slow under load). Known gap pinned with
`test.fail()`: a keyboard-focused rail item shows no tooltip.

### Pull-request previews (row 14.25, `apps/academorix/journeys/src/__tests__/preview`, project `preview`)

A PR's Encore preview environment runs every provider as a fake (`services/platform/service-kit/provider-mode.ts`): SMS, WhatsApp,
email, push and Twilio Verify codes land in the recorded inbox (notifications `test_outbox`), Stripe, Stripe Billing,
AI and virus scanning answer from their deterministic fakes, Footbar and calendar sync from recorded payloads, and
every provider webhook verifies against fixed preview signing values. The preview seeds the demo world by itself when
it starts (`tenancy/preview-seed.ts`, idempotent) and creates the preview operator `operator@preview.academorix.test`
on the support roster. Staging and production never select the fakes: the process refuses to start if they do.

```bash
E2E_PREVIEW_PR=123 ACADEMORIX_DEMO_PASSWORD=… pnpm --filter @academorix/journeys e2e:preview
```

`inbox.test.ts` reads a phone code and a magic link from the inbox (`GET /ops/test/outbox`, operator only) and types
them in; `webhooks.test.ts` posts the recorded callbacks in `apps/academorix/journeys/src/__tests__/preview/webhooks/` (Stripe
`payment_intent.succeeded`, WhatsApp `delivered` / `read`, Twilio `failed`, Resend `bounced`, Footbar session upload)
with a valid signature, and a forged copy of each that must be refused. The password is the preview's
`DemoAccountPassword` secret (Encore, development type); without it the operator account is passwordless and the
project skips. A preview needs the GitHub / Encore preview setup (13.13, 13.14, 14.9).

## What a pass means

- **Journeys:** every spec green or deliberately skipped with a printed reason; no skip because the seed was missing
  (that is a failed `journeys-setup`, which names the missing step). `fixme` counts as not yet verified.
- **Real data, not render checks:** money is confirmed in the ledger via the API, messages in the recipient's inbox,
  isolation by what the server answers, never only by what the UI hides.
- **Clean console:** no uncaught page errors; no `NaN`, `undefined` or "coming soon" placeholders on report pages.
- **Mobile:** each Maestro flow ends on its asserted state and its screenshots show no error toasts.
- Release gate additionally: `pnpm verify`, `encore test` (isolation tests) and the device checklist below.

## Physical-device-only checks

Not automatable on a simulator; run by a person on a TestFlight / EAS preview build before each release:

1. **Stripe card** in the PaymentSheet with a test card, including a 3-D Secure test card, and a declined card.
2. **Apple Pay** (and Google Pay on Android) in the PaymentSheet: needs a real wallet and the merchant id; test mode.
3. **Face ID**: payment confirmation, app unlock after 30 s in background, fallback to passcode, denied permission.
4. **Push**: permission primer, device registration, a push for an announcement and an invoice reminder arriving with
   the app closed, tapping it deep-links to the right screen; notification text names no child.
5. Camera / photo permissions (pickup person photo, document scan) and the Apple Wallet pass once built.

## Backend hooks

Local-only endpoints the suites use. Each is guarded by `localDevOnly()` (`packages/figentra/backend-kit/src/core/dev-only.ts`, imported as `@academorix/backend-kit/dev-only`) and answers
`not_found` on every deployed environment; tenant and user come from `AuthData`, never from input.

The Dev tools drawer's two endpoints — the seed account list (`GET /dev/demo-accounts`) and the seed-only sign-in
(`POST /auth/dev/seed-sign-in`) — use `testEnvOnly()` (`services/platform/service-kit/test-env-only.ts`) instead: local, dev, previews
and staging-gcp / staging-aws, never production; outside a local run each call needs a valid Cloudflare Access token
(`Cf-Access-Jwt-Assertion`) for the environment's Access apps (`cfAccess.*` in `services/platform/service-kit/env-config.ts`; unset
fails closed). The ACA-2189 check (`services/platform/service-kit/__tests__/dev-endpoints-local-only.test.ts`) requires every `/dev/` endpoint to
call one of the two guards first.

On staging the console is behind Access and the API is not, so the staging console Worker forwards only `/api/dev/*`
and `/api/auth/dev/*` to the API, with the Access token (`apps/academorix/console/src/worker/dev-tools-proxy.ts`, `DEV_TOOLS_PROXY` in
`wrangler.jsonc`; never production). There "Sign in now" asks for a one-time console hand-off (`handoff: true`) and
redeems it at the API's own host (`POST /auth/console-handoff/redeem`), so the session cookie belongs to the API host.

Where each environment's Access settings come from (CTO, 27 Nov):

| Environment | Access app (AUD) | Dev tools |
| --- | --- | --- |
| staging (`staging.console.academorix.com`; API `staging-gcp` / `staging-aws`) | "Academorix console dev routes (staging)", covering `/api/dev/*` and `/api/auth/dev/*` | on, behind Access |
| staging-aws console hosts (`*.academorix.online`) | none until its own Access app exists | the Worker refuses every call |
| previews (retiring) | none (`cfAccess.audiences.preview` is empty) | none: every call `not_found` |
| dev | none yet | none outside a local run |
| production | never | never |

- **Team domain**: `academorix.cloudflareaccess.com`, for both the API (`cfAccess.teamDomain` in
  `services/platform/service-kit/env-config.ts`) and the console Worker (`CF_ACCESS_TEAM_DOMAIN` in `apps/academorix/console/wrangler.jsonc`).
- **The API's AUD tags** are config in `services/platform/service-kit/env-config.ts` (`cfAccess.audiences.*`; empty = fails closed).
- **The staging console Worker's AUD** is never in `wrangler.jsonc`: it lives in Infisical `/ci` as `CF_ACCESS_AUD`,
  per environment, and `packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh` (run by `frontends.yml`) passes it to the staging deploy as
  `--var CF_ACCESS_AUD:<value>`. `--ensure-keys` creates the key as `__unset__`; missing, empty or `__unset__` means no
  AUD, and the Worker then refuses every Dev tools call. staging-aws shares staging's `/ci` but gets no `--var` (its
  hosts are not in that Access app).
- **The Worker's own check** (`apps/academorix/console/src/worker/access-jwt.ts`), before anything is forwarded: RS256 only, a `kid`
  from the team's `/cdn-cgi/access/certs`, a valid signature, `iss` = `https://academorix.cloudflareaccess.com`,
  `aud` = the configured AUD, `exp` in the future (plus sane `nbf` / `iat`), and a person or service token. It fails
  closed: no token, a bad token, unset config or an unreachable key endpoint answers `404 not_found` and nothing reaches
  the API. The API verifies the same token again (`services/platform/service-kit/cf-access.ts`).

**Owner step** (once, before Dev tools work on staging): set `CF_ACCESS_AUD` in Infisical `/ci` for **staging** =
`4d0495d8462c3f90da96c761e2d2c4e9b32056fcbf3480144c28e14d100ab668` (the AUD tag of "Academorix console dev routes
(staging)"; public, not a secret), and let it sync to the `staging` GitHub Environment. The next staging frontends
deploy picks it up.

| Hook | Used by |
| --- | --- |
| `POST /dev/expire-trial` (`services/platform/identity/tenancy/src/modules/tenancy/actions/plans.action.ts`): ends the caller's academy trial now (status `read_only`) | `journeys/05-trial-expiry` — expiry → read-only → choose plan → writes work |
| `POST /dev/tenancy/founding-choice` (`services/platform/identity/tenancy/src/modules/founding/actions/founding-places.action.ts`): the next self-serve academy an address founds is founding (`founding: true`) or on the standard 15-day trial (`false`), once, whatever founding places remain; the Ops setting is never written | `journeys/01-signup-trial` (both paths), `journeys/05-trial-expiry` and `console/sign-up` (the 15-day trial) |
| `POST /dev/support/roster` (`services/platform/support/src/modules/support/actions/operator.action.ts`): puts the caller on the operator roster (no TOTP enrolled) | `api/scenarios/support.test.ts` — operator step-up gate |

## Seed gaps (found while writing the suite)

- Fixed 2026-10-04: admin (Farah), finance (Karim), adult athlete (Maya) and a dedicated DSL / branch manager (Huda)
  are seeded; every tenant-owned table has demo rows (`services/platform/service-kit/seed/__tests__/coverage.test.ts`).
- Cash payments: the console says the receipt number is optional, but `POST /commerce/admin/invoices/:id/payments`
  rejects an empty reference. The journey fills one; the UI or the API should change.
- Trial candidates, today's reception arrivals, a session for Lina today and registers are assumed present in the seed
  (the specs fail with that message if not).
- The console has no staff-invite UI on `/settings/users` ("arrives with the next release"); the invite journey uses
  `/coaches/invite`.

## Notes carried over from the retired agent reports in `apps/academorix/journeys`

The five stale reports (mission, QA, coverage, accessibility and cross-browser trackers) were deleted; they held
"TBD" tables and no unique facts. What stays true: the fixture projects run Chromium, Firefox and WebKit plus a 375 px
mobile pass (`console-firefox`, `console-webkit`, `console-mobile`, `landing-*`); axe-core accessibility specs live in
`console/a11y.test.ts` and `landing/a11y.test.ts`; WCAG 2.2 AA is the bar.
