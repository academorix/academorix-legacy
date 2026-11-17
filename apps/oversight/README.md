# @academorix/oversight

Academorix Oversight: the command centre a sports authority uses to oversee the youth sports
academies in its jurisdiction. This app is the **beta demo**: the real front end on sample data,
shown with the permanent strip "Beta preview · sample data". No backend, no real person or academy.

Vite + React 19 + React Router, HeroUI v3 + HeroUI Pro, the brand tokens and the theming package:
the same stack and layout as `apps/operator` and `apps/console`.

## Run

```bash
pnpm --filter @academorix/oversight dev        # http://localhost:3400
pnpm --filter @academorix/oversight typecheck
pnpm --filter @academorix/oversight lint
pnpm --filter @academorix/oversight test
pnpm --filter @academorix/oversight build
```

Data: `VITE_OVERSIGHT_DATA=fixture` (default) is the demo on sample data; `VITE_OVERSIGHT_DATA=http` calls the
server (`VITE_OVERSIGHT_API_URL`, default `/api`) and the build holds no fixture code. To try the HTTP adapter in a browser
with no backend (development only), add `VITE_OVERSIGHT_MOCK=1`: the page answers its own calls from the package's mock
server. See `AGENTS.md` and `docs/specs/oversight-api.md` 7.9.

### The authority host (a real server)

On an authority's own host (`oversight.<authority>.example`) the same Worker that serves the files
(`worker/index.ts`, `wrangler.jsonc`) does what a static page cannot. The browser holds a host-only
session cookie and never a token; the app's `fetch` calls only its own origin.

| Route | What it does | Where |
| --- | --- | --- |
| `GET /auth/start?next=/x[&method&provider]` | checks the host is an authority's (`GET /public/sign-in/context`), keeps the PKCE verifier, state and `next` in `__Host-amx_pkce`, 302 to `<AUTH_ORIGIN>/custom-host?return&state&code_challenge` | `worker/auth.ts` |
| `GET /auth/callback?code&state` | state against the cookie, then `POST /identity/realm-host/exchange`, sets `__Host-amx_session` (HttpOnly, Secure, SameSite=Lax, Path=/, Max-Age from `expiresAt`), 302 to `next` (a path of this host only). Any refusal ends on `/signed-out?why=state\|link` | `worker/auth.ts` |
| `GET /auth/invitation?token=` | hands a new official to the sign-in host's invitation page (assumed, not built there yet: spec 11.2) | `worker/auth.ts` |
| `/api/*` | the same-origin proxy: an allow-list of API paths (no `/dev/*`, no password sign-in, no academy endpoint), cookie, origin, referer and client address stripped, one `Authorization: Bearer`, a write needs `X-Oversight-Request: 1` and this host's own `Origin`, no `Set-Cookie` back | `worker/proxy.ts` |
| `/api/auth/list-sessions`, `revoke-session`, `revoke-other-sessions` | answered by the Worker in the contract's shapes (the API's lists hold every session's token) | `worker/sessions.ts` |
| everything else | the static files, `index.html` for any page address, with the security headers (CSP with `connect-src 'self'` and the map's tile host, HSTS, no framing) | `worker/headers.ts` |

Bindings (`wrangler.jsonc` `vars`, none is a secret): `API_ORIGIN`, `AUTH_ORIGIN`, `ENVIRONMENT`; the optional
secret binding `EDGE_WORKER_SHARED_SECRET` (the owner sets it) lets the API's per-address limits count each visitor.

The app reads the real server with `VITE_OVERSIGHT_DATA=http` (the build holds no fixture code). Its adapter then
reads the identity and tenancy answers in their own shapes (`platformIdentity`) and asks identity first for the
session (`principalFirst`).

### Run the Worker locally

```bash
# 1. a build that talks to the server through the Worker
VITE_OVERSIGHT_DATA=http pnpm --filter @academorix/oversight build        # or the hybrid below
# 2. the Worker, on a port that is not 3400 (that is the dev server)
cd apps/oversight && pnpm exec wrangler dev --port 3403                  # reads `vars` (API_ORIGIN, AUTH_ORIGIN)
# 3. open http://oversight.nysa.localhost:3403  (Chromium resolves *.localhost; Secure cookies work there)
```

The sign-in host is another site: `AUTH_ORIGIN` must be one that serves `/custom-host` (the console on
`auth.<apex>`), and its page returns to `https://<host>/auth/callback`, so a local run is easiest with the
journeys below, which play that page.

**The hybrid build** (`VITE_OVERSIGHT_DATA=http VITE_OVERSIGHT_MOCK_SERVICES=oversight`, development and the
journeys only): the `oversight` service is answered by the package's mock server in the page (signed in as the
sample official) and identity and tenancy are the real ones through `/api`. A build with the flag holds the
fixture; `check-no-fixtures --dist` treats it like `VITE_OVERSIGHT_MOCK=1`: never deploy one.

### Tests of the authority host

- `pnpm --filter @academorix/oversight test`: the Worker's unit tests (`worker/worker.test.ts`: every branch of
  start, callback, proxy, devices, headers; state mismatch, expired and used codes, bad host, origin and CSRF,
  cookie attributes, header stripping, open redirects) and `src/lib`.
- `tests/e2e-auth/run.mjs`: Chromium through the real Worker handler, in two modes, no dependency of its own
  (Playwright is `tests/e2e`'s):

  ```bash
  VITE_OVERSIGHT_DATA=http VITE_OVERSIGHT_MOCK_SERVICES=oversight \
    pnpm --filter @academorix/oversight exec vite build --outDir /tmp/oversight-hybrid --emptyOutDir
  node apps/oversight/tests/e2e-auth/run.mjs --mode mock --dist /tmp/oversight-hybrid --shots /tmp/shots
  node apps/oversight/tests/e2e-auth/run.mjs --mode live --dist /tmp/oversight-hybrid --api http://localhost:4170
  ```

  `--mode mock` uses `mock-identity.mjs`, an in-memory stand-in for the identity and tenancy endpoints in the
  shapes the real instance answers: it runs anywhere and reaches the states a live one cannot be made to show
  (a session ended by policy, a second factor due, a lock, each invitation state, the countdown). Every
  assertion is labelled MOCK. `--mode live` runs against the sign-in session's Encore instance (seeded with
  the instance's `/dev/seed-authority`, signed in with its `/dev/sign-in` using `method: "passkey"`, local only); the
  sign-in host's `/custom-host` page is played by `harness.mjs` (`POST /identity/realm-host/authorize`, then
  the callback). Everything else in the journey is real: PKCE and exchange, the cookie, the proxy, the
  principal, the sessions, the 401s. Assertions are labelled LIVE. Neither mode runs `services/oversight`.
  The live run signs the inspector out of every other device: use it on a local database only.

## How it is put together

| Part | Where |
| --- | --- |
| Data | `@academorix/oversight-api`: screens call its hooks. `src/lib/backend.ts` builds the client (`loadApi`, awaited before the first render) and is the only file that imports an adapter; the fixture is loaded only in fixture mode |
| Switches | `VITE_OVERSIGHT_DATA_<DOMAIN>=fixture\|http` per domain (default `fixture`); see the package README |
| Authority brand | `src/lib/brand.tsx`: one colour and a heading face from the session's authority, turned into tokens by `@academorix/theming`. Status colours, privacy marks and data colours are not part of a brand |
| Jurisdiction | `src/lib/i18n.tsx`: the authority's profile decides the languages offered, the time zone and the words of its law. `useI18n().t` fills `{licence}`, `{Inspections}`, `{unit}`, `{minCount}` and the rest into every message |
| Strings | `packages/figentra/i18n/locales/<code>/oversight.json` (keys `oversight.*`; `en` is the source, `ar` is complete, the other thirteen of the fifteen languages arrive from the translation run and may be partial; `oversight-coverage.json` is generated). `src/lib/locales.ts` is the one registry of the fifteen languages; how to add one: `docs/standards/oversight-languages.md` |
| Navigation | `src/lib/nav.ts`: the rail of board CcRail, one entry per built section, filtered by the sections the server granted; `nav.test.ts` checks the order, that nothing is listed twice and that every item has a route |
| Fonts | Barlow (UI, amounts), Barlow Condensed 800 and 900 italic (display and big figures), Geist and Geist Mono (codes and references; the two Mono files are copied into `public/fonts/files`, SIL OFL), Tajawal / Changa for Arabic, and per script (all self-hosted, `public/fonts/README.md`): Noto Sans Arabic (Urdu), Vazirmatn (Persian), Noto Sans Devanagari / Bengali / Malayalam / SC, Roboto and Roboto Condensed (Cyrillic) |
| Map | `src/components/map`: HeroUI Pro `Map` (MapLibre), lazy-loaded; tile styles only in `src/lib/map-config.ts` |
| Work surface | `src/components/work-surface/` (the folded rail, the top bar's view slot, the toolbar's panel toggles, `WorkSurfaceLayout` with the docked sidebar and aside and the phone's bottom sheet, the map controls, the shared hover of a list row and its mark) with its rules as pure functions in `src/lib/work-surface.ts`; `/map` is the one work surface (`AGENTS.md` rule 15 says which routes are and why) |
| Kit | `src/components/kit.tsx`: band and level chips, the privacy marks, bands bar, page states |

The demo menu (top bar) signs in as another sample official, shows the sample world as the second
invented authority, and resets the demo. It exists only while the session comes from the fixture
adapter.

## Routes

Signed in, inside the shell (the rail of board CcRail: one unnamed group, then Work and Insight; a
section the server does not grant is not listed, and an address of a section that is not theirs
sends the official to the first page they may open). Every screen is its own lazy chunk.

| Address | Screen | Section |
| --- | --- | --- |
| `/` | Command centre | wall |
| `/wall` | The wall (1920 x 1080, outside the shell) | wall |
| `/overview` | Overview | overview |
| `/national` | National view | national |
| `/academies`, `/academies/compare`, `/academies/:academyId/:tab?` | Academies, compare, an academy | academies |
| `/map` | Map (a work surface: docked list and aside, details in the aside; `?sel=` names what is chosen) | map |
| `/alerts` | Alerts | alerts |
| `/calls` | Caller lookup | calls |
| `/audit` | Audit workspace | audit |
| `/standards`, `/standards/publish`, `/standards/score`, `/standards/:standardId`, `/rulebook` | Standards, publishing, how the score works, one standard, the rulebook | standards |
| `/evidence`, `/evidence/:itemId` | Evidence queue and review | any official |
| `/inspections`, `/inspections/route`, `/inspections/:inspectionId/checklist`, `/corrective`, `/corrective/:actionId` | Inspections, a day's route, the visit checklist, corrective actions | inspections |
| `/cases`, `/cases/ladder`, `/cases/:caseId`, `/cases/:caseId/appeal` | Cases, the ladder, a case, an appeal | cases |
| `/safeguarding`, `/safeguarding/referral` | Safeguarding, the referral hand-off | safeguarding |
| `/participation` | Participation and the pathway view | participation |
| `/reports`, `/reports/minister` | Reports, the minister's report | reports |
| `/requests`, `/requests/new`, `/requests/:requestId`, `/requests/:requestId/view` | Named record requests | requests |
| `/pilot/setup/:step?` | Pilot set-up (six steps) | settings |
| `/pricing`, `/pilot/invite` | Open Settings "Plan and contract", the fifth set-up step | redirects |
| `?settings=<section>` on any address | Settings window (officials, approvals, audit, brand, connections, boundaries, sign-in, plan) | settings |
| `/assistant` | Lands on the official's home with the Assistant open | assistant |

Outside the shell, with no sign-in or with the demo's:

| Address | Screen |
| --- | --- |
| `/register`, `/register/:slug` | The public register |
| `/portal`, `/portal/report`, `/portal/api` | The academy portal, the quarterly report, the import API guide |
| `/academy-side/*` | The academy's side (sample pages of the academy's own console) |
| `/inspector/*` | The inspector's app (visits, findings, outbox, account, a visit, a finding, a photo, the sign-off) |
| `/beta`, `/beta/request`, `/beta/invitation` | The beta's own pages |

The demo menu opens every side door above (register, portal, import API, academy's side, inspector
app, beta, pilot set-up, pricing), lists every sample official of the authority shown, switches the
authority, switches on the states of the product (first run and the others) and resets the demo:
"Reset demo data" returns the whole stored state of every domain to a fresh one.

## What the build lane needs

The app is **not in any workflow yet**. Nothing here deploys it; the build lane adds it to
`.github/workflows/frontends.yml` and `tools/scripts/deploy-frontends.sh` (a target beside
`operator`) and makes the first deploy.

| What | Value |
| --- | --- |
| Package filter | `@academorix/oversight` |
| Checks | `pnpm --filter @academorix/oversight typecheck`, `lint`, `test`; `pnpm --filter @academorix/oversight-api typecheck`, `lint`, `test` |
| Build command | `pnpm --filter @academorix/oversight build` (Vite, then `scripts/check-no-fixtures.mjs --dist`) |
| Output directory | `apps/oversight/dist` (static files; no source maps: `build.sourcemap` is `false`) |
| Wrangler config | `apps/oversight/wrangler.jsonc` |
| Deploy, demo address | `cd apps/oversight && pnpm exec wrangler deploy --env demo` (Worker `academorix-oversight-demo`) |
| Deploy, dev | `cd apps/oversight && pnpm exec wrangler deploy --env dev` (Worker `academorix-oversight-dev`, workers.dev only) |
| Secrets | none for the demo address. An authority host may set the optional `EDGE_WORKER_SHARED_SECRET` binding (owner, Infisical first) |
| Environment variables | the demo needs none. An authority host's Worker takes `API_ORIGIN`, `AUTH_ORIGIN`, `ENVIRONMENT` from `wrangler.jsonc` `vars` per environment (`staging`, `production` hold placeholders for the build lane to confirm) |
| Headers | the Worker sets them on every response (`worker/headers.ts`); `public/_headers` is the static-assets equivalent |
| Single-page fallback | `assets.not_found_handling: "single-page-application"` (deep links such as `/register/<slug>` open) |

Without `--env`, `wrangler deploy` reaches workers.dev only, never the demo address.

For an authority's own host (not the demo address) the build lane also needs:

- **Wrangler:** `wrangler.jsonc` now has `main: worker/index.ts`, the `ASSETS` binding with `run_worker_first`, and
  `env.staging` and `env.production` blocks (no `routes` yet). Build with `VITE_OVERSIGHT_DATA=http`; never with a
  `VITE_OVERSIGHT_MOCK*` flag.
- **Hostnames:** an authority's `oversight.`, `register.` and `portal.` hosts are registered in the realm registry
  (tenancy `realm_hosts`, verified by DNS) and are custom hostnames of this Worker through Cloudflare for SaaS, as an
  academy's custom domain is (ADR 0014 section 7): the authority adds a CNAME and a TXT record; `*/*` zone routes
  or the SaaS fallback origin send them here. `*.localhost` names reach the local instance without DNS.
- **`/api` proxy:** nothing to set up beyond `API_ORIGIN`; the API does no CORS for an authority host.
- **The sign-in host:** its `/custom-host` page must hand back to `https://<host>/auth/callback` for an
  authority host (it does for any registered realm host), and an invitation page at `/authority-invitation`
  (spec 11.2).
- **CSP:** `connect-src 'self'` plus the map's tile host; a new outside host is added in `worker/headers.ts`, the
  tile list in `public/_headers` and here.

Optional switches, **all left unset for the demo** (unset means the sample data; `http` sends that
domain to an API that does not exist yet, and every call would answer `unavailable`):

`VITE_OVERSIGHT_DATA_SESSION`, `VITE_OVERSIGHT_DATA_OVERVIEW`, `VITE_OVERSIGHT_DATA_MAP`,
`VITE_OVERSIGHT_DATA_ENTITIES`, `VITE_OVERSIGHT_DATA_ACADEMIES`, `VITE_OVERSIGHT_DATA_INSPECTIONS`,
`VITE_OVERSIGHT_DATA_CASES`, `VITE_OVERSIGHT_DATA_SAFEGUARDING`, `VITE_OVERSIGHT_DATA_REPORTS`,
`VITE_OVERSIGHT_DATA_REQUESTS`, `VITE_OVERSIGHT_DATA_REGISTER`, `VITE_OVERSIGHT_DATA_PORTAL`,
`VITE_OVERSIGHT_DATA_ASSISTANT`, `VITE_OVERSIGHT_DATA_SETUP`, `VITE_OVERSIGHT_DATA_ACCESS`,
`VITE_OVERSIGHT_DATA_AUDIT`, `VITE_OVERSIGHT_DATA_SETTINGS`, `VITE_OVERSIGHT_DATA_STANDARDS`,
`VITE_OVERSIGHT_DATA_EVIDENCE`, `VITE_OVERSIGHT_DATA_ALERTS`, `VITE_OVERSIGHT_DATA_ONBOARDING`,
`VITE_OVERSIGHT_DATA_ACADEMYSIDE`, `VITE_OVERSIGHT_DATA_ACADEMY_RECORD`,
`VITE_OVERSIGHT_DATA_PARTICIPATION`, `VITE_OVERSIGHT_DATA_CALLS`.

What the pages load from outside their own address: the map's style from
`basemaps.cartocdn.com` and its tiles, glyphs and sprite from `tiles.basemaps.cartocdn.com`
(`src/lib/map-config.ts`). The Content-Security-Policy in `public/_headers` allows those two hosts
and nothing else, and no inline script. When the tile host changes, change both files.

## The demo address

Proposed address: **`https://oversight-demo.academorix.com`**.

It is a Cloudflare **Custom Domain** on the Worker `academorix-oversight-demo`, declared in
`wrangler.jsonc` (`env.demo`) the same way `ops.academorix.com` and `app.academorix.com` are
(`docs/runbooks/domains.md` §1b). **Nobody adds a DNS record by hand:** Cloudflare creates the
record and the certificate itself on the first deploy, because the `academorix.com` zone is on
the same account.

Who does what:

- **The build lane** wires CI and makes the first deploy (`wrangler deploy --env demo`).
- **The owner** says yes to the address and checks it. No secret and no value to give.

The owner's steps, in order:

1. **Agree the address.** Tell the build lane "yes, `oversight-demo.academorix.com`", or give
   another name. A different name is one line in `apps/oversight/wrangler.jsonc`
   (`env.demo.routes[0].pattern`).
2. **Check the name is free** (one minute, before the first deploy; a record with the same name
   makes the deploy fail):
   1. Open <https://dash.cloudflare.com> and choose the account **Academorix**.
   2. Click the domain **academorix.com**.
   3. In the left menu click **DNS**, then **Records**.
   4. Type `oversight-demo` in the search box above the table.
   5. The table must be empty. If a record shows, tell the build lane; do not delete it yourself
      unless you made it.
3. **Wait for the build lane's message** that the first deploy is done. Nothing to press.
4. **See what Cloudflare made** (optional):
   1. <https://dash.cloudflare.com> → account **Academorix** → **Workers & Pages** (left menu,
      under Compute).
   2. Click **academorix-oversight-demo**.
   3. Click **Settings**, then find **Domains & Routes**.
   4. It lists `oversight-demo.academorix.com` with the type **Custom domain**. Under
      **DNS → Records** of `academorix.com` there is now a row with the name `oversight-demo`,
      the content `academorix-oversight-demo` and the type shown as **Worker**, proxied. Cloudflare
      owns that row: it cannot be edited there, only removed with the Custom Domain.
5. **Check it is up:**
   1. Open <https://oversight-demo.academorix.com>. The sign-in page of the sample authority
      shows, with the strip "Beta preview · sample data" at the top and a padlock in the address
      bar. A new certificate can take up to 15 minutes; until then the browser may warn.
   2. Press **Continue with your NYSA account**. The command centre opens with a map.
   3. Open <https://oversight-demo.academorix.com/register>. The public register opens without
      signing in.
   4. In the top bar press **Demo**, then **Reset demo data**: you are back at the sign-in page.

If the address ever has to be added by hand instead (the route removed from `wrangler.jsonc`):
**Workers & Pages** → **academorix-oversight-demo** → **Settings** → **Domains & Routes** →
**Add** → **Custom domain** → type `oversight-demo.academorix.com` → **Add domain**. Cloudflare
adds the DNS record when you press that button.

To take the demo down: the same **Domains & Routes** list → the three dots beside
`oversight-demo.academorix.com` → **Delete**. The address stops answering and the DNS row goes
with it.

The demo is never listed in search (`X-Robots-Tag: noindex, nofollow`, the page's own robots tag
and `public/robots.txt`). Anyone who has the address can open it: it shows invented data only.
