# @academorix/oversight

Academorix Oversight: the command centre a sports authority uses to oversee the youth sports
academies in its jurisdiction. One front end, two builds (`VITE_OVERSIGHT_MODE`, "Production mode" below): the
**demo** (the beta) is the real front end on sample data, shown with the permanent strip "Beta preview · sample
data", with no backend and no real person or academy; **production** talks to a real server only and holds nothing
of the demo.

Vite + React 19 + React Router, HeroUI v3 + HeroUI Pro, the brand tokens and the theming package:
the same stack and layout as `apps/academorix/ops` and `apps/academorix/console`.

## Run

```bash
pnpm --filter @academorix/oversight dev        # http://localhost:3400
pnpm --filter @academorix/oversight typecheck
pnpm --filter @academorix/oversight lint
pnpm --filter @academorix/oversight test
pnpm --filter @academorix/oversight build
```

The app's node tests import the built `dist` of `@academorix/oversight-api` and `@academorix/domain`, which a plain `pnpm install` does not make: build both first (`pnpm --filter @academorix/domain --filter @academorix/oversight-api build`, on the shared box through `box-heavy`), or ten test files fail to load with `ERR_MODULE_NOT_FOUND`. CI must build them before this test step.

Data: `VITE_OVERSIGHT_DATA=fixture` (default) is the demo on sample data; `VITE_OVERSIGHT_DATA=http` calls the
server (`VITE_OVERSIGHT_API_URL`, default `/api`) and the build holds no fixture code. To try the HTTP adapter in a browser
with no backend (development only), add `VITE_OVERSIGHT_MOCK=1`: the page answers its own calls from the package's mock
server. See `AGENTS.md` and `apps/academorix/docs/src/internal/specs/oversight-api.md` 7.9.

### The authority host (a real server)

On an authority's own host (`oversight.<authority>.example`) the same Worker that serves the files
(`src/worker/index.ts`, `wrangler.jsonc`) does what a static page cannot. The browser holds a host-only
session cookie and never a token; the app's `fetch` calls only its own origin.

| Route | What it does | Where |
| --- | --- | --- |
| `GET /auth/start?next=/x[&method&provider]` | checks the host is an authority's (`GET /public/sign-in/context`), keeps the PKCE verifier, state and `next` in `__Host-amx_pkce`, 302 to `<AUTH_ORIGIN>/custom-host?return&state&code_challenge` | `src/worker/auth.ts` |
| `GET /auth/callback?code&state` | state against the cookie, then `POST /identity/realm-host/exchange`, sets `__Host-amx_session` (HttpOnly, Secure, SameSite=Lax, Path=/, Max-Age from `expiresAt`), 302 to `next` (a path of this host only). Any refusal ends on `/signed-out?why=state\|link` | `src/worker/auth.ts` |
| `GET /auth/invitation?token=` | hands a new official to the sign-in host's invitation page (assumed, not built there yet: spec 11.2) | `src/worker/auth.ts` |
| `/api/*` | the same-origin proxy: an allow-list of API paths (no `/dev/*`, no password sign-in, no academy endpoint), cookie, origin, referer and client address stripped, one `Authorization: Bearer`, a write needs `X-Oversight-Request: 1` and this host's own `Origin`, no `Set-Cookie` back | `src/worker/proxy.ts` |
| `/api/auth/list-sessions`, `revoke-session`, `revoke-other-sessions` | answered by the Worker in the contract's shapes (the API's lists hold every session's token) | `src/worker/sessions.ts` |
| everything else | the static files, `index.html` for any page address, with the security headers (CSP with `connect-src 'self'` and the map's tile host, HSTS, no framing) | `src/worker/headers.ts` |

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
cd apps/oversight/oversight && pnpm exec wrangler dev --port 3403                  # reads `vars` (API_ORIGIN, AUTH_ORIGIN)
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

- `pnpm --filter @academorix/oversight test`: the Worker's unit tests (`src/worker/__tests__/worker.test.ts`: every branch of
  start, callback, proxy, devices, headers; state mismatch, expired and used codes, bad host, origin and CSRF,
  cookie attributes, header stripping, open redirects) and `src/lib`.
- `__tests__/e2e-auth/run.mjs`: Chromium through the real Worker handler, in two modes, no dependency of its own
  (Playwright is `apps/e2e`'s):

  ```bash
  VITE_OVERSIGHT_DATA=http VITE_OVERSIGHT_MOCK_SERVICES=oversight \
    pnpm --filter @academorix/oversight exec vite build --outDir /tmp/oversight-hybrid --emptyOutDir
  node apps/oversight/oversight/__tests__/e2e-auth/run.mjs --mode mock --dist /tmp/oversight-hybrid --shots /tmp/shots
  node apps/oversight/oversight/__tests__/e2e-auth/run.mjs --mode live --dist /tmp/oversight-hybrid --api http://localhost:4170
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

### Journeys on the mock server

`apps/e2e/oversight` (the `@academorix/e2e` package, ACA-819) drives the app on its HTTP adapter with the page
answering its own calls from the package's mock server: a `VITE_OVERSIGHT_DATA=http VITE_OVERSIGHT_MOCK=1` build
served by `vite preview` on :4400, no backend, no Worker. Three Playwright projects, only with `E2E_ONLY=oversight`:

- `oversight`: the screens of the last waves load through the adapter (approvals, applications, sent reports, the
  exceptions count, the visit inboxes and routes, pilot set-up, compare, national; the settings sections for
  approvals, visit rules and devices), and journeys through them: the approvals scopes, an application opened
  from its row, the call desk for the call-centre official and "Not available" for one without the section, a
  session that ends while a screen is open (the sign-in in place, same address), and Arabic right to left.
- `oversight-a11y` and `oversight-a11y-rtl`: axe (blocking) over `/` signed in, the sign-in and `/register`, in
  English and in Arabic.

```bash
pnpm --filter @academorix/e2e e2e:oversight          # builds into apps/e2e/.cache/oversight-mock, serves :4400
```

A journey signs in as the hybrid build does (`src/lib/backend.ts`): it catches `window.__oversightMock` as the app
sets it, opens an official's session on the mock and picks the official on the mock's fixture
(`apps/e2e/oversight/support/mock.ts`). Every word it looks for is read from the catalogue. The build is a mock
build: it holds the fixture and is never deployed.

## Production mode

One build flag decides what the app is: `VITE_OVERSIGHT_MODE=demo|production` (`src/functions/mode.function.ts`; unset is `demo`
for now, a word that is neither is a stop, below). It is read when the app is built, so the other mode's code is
not hidden but absent.

| | `demo` (the beta) | `production` (a real server) |
| --- | --- | --- |
| Data | the fixture adapter (sample world), or the HTTP adapter with the per-domain switches | the HTTP adapter only, whatever `VITE_OVERSIGHT_DATA*` say; the fixture and both mock servers are not in the build |
| Sign-in | the sample sign-in and its second authority (`screens/demo-sign-in.tsx`) | the Worker's sign-in round trip (`screens/sign-in.tsx`): no password, no sample official |
| Top bar | the Demo menu: sample officials, the other authority, the states of the product, "Reset demo data" | none |
| Invitation code | the demo host's gate and `/beta` (`screens/demo-access.tsx`, `lib/demo-gate.ts`) | none: `/beta` sends the address home |
| Academy's side | `/academy-side/*`, sample pages of an academy's own console | none (a real academy signs in to its own console) |
| Strip | "Beta preview · sample data" on every screen | "Preview environment · test data only", only where the server says its environment is `beta` |
| Words | the catalogue as written | each key with an `@production` wording is read with it (below); the demo's own keys (`oversight.demo.*`, `oversight.academySide.*`) are not in the files |
| Request access | `/request-access` and `/request-access/invitation`, plus two links back to the demo host | the same pages, neutral; `/beta/request` and `/beta/invitation` still arrive at them in both modes |
| `public/` | the sample crests and portraits | none of them (`img-*.webp`, the sample crests); the drawn characters stay |

How the build proves it, in three layers, none of which needs a browser:

1. **Source** (`pnpm --filter @academorix/oversight lint`, `scripts/check-no-fixtures.mjs`): only `lib/backend.ts`
   imports an adapter; the demo's own files (`scripts/check-no-fixtures.mjs` `DEMO_FILE`) are loaded only by
   `app.tsx` and `components/app-shell.tsx`, by a dynamic `import()`, inside an `isDemo` branch; the demo's hooks
   (`useDemo`, `useStartSignIn`, `useStartEmailSignIn`, `useRedeemBetaCode`, `useAcademyViewers`) are used nowhere else.
2. **Catalogue** (`scripts/mode-catalogue.mjs`, checked by `scripts/check-strings.mjs`, applied by `vite.config.ts`
   while the JSON is imported): `X@production` is the production wording of the key `X`; a production build puts it
   under `X` and drops the suffix, a demo build drops it; the demo's own prefixes are dropped from production. A
   production wording must have the same `{values}`, may not say demo, beta or sample, and Arabic has exactly the ones
   English has.
3. **Build output** (`pnpm --filter @academorix/oversight build` ends with `check-no-fixtures --dist`, which reads
   `VITE_OVERSIGHT_MODE` from the same environment): a production build fails when any script holds a fixture string,
   a demo key or word (`scripts/dist-rules.mjs` `FIXTURE_ONLY`, `DEMO_ONLY`), when it was made with a mock flag
   (`VITE_OVERSIGHT_MOCK`, `VITE_OVERSIGHT_MOCK_SERVICES`), when `dist/` holds a sample crest or portrait, when the
   page carries a robots tag (the Worker decides indexing, a tag in the page would override it), or when
   `dist/build.json` does not say `production`. A demo build is checked the other way round: the fixture must be
   there, so the check is not blind.

### Environment configuration

Everything is public configuration: a key, a token or a licence value never goes in one. `src/functions/config.function.ts` reads and
checks the build variables once (`config.test.ts` fails when a variable of its table is missing here); in production
a wrong one stops the app before the first render and the page names the variable, never the value
(`src/functions/boot/config-failure.function.ts`). In the demo only a mode word that is neither `demo` nor `production` stops it, so a typo of
`production` is never a quiet demo on a real address.

| Variable | Where | Required | Default | What it is |
| --- | --- | --- | --- | --- |
| `VITE_OVERSIGHT_MODE` | build | yes | `demo` | `demo` or `production` (above) |
| `VITE_OVERSIGHT_API_URL` | build | no | `/api` | the API's base: `/api` is the page's own host proxying it (the Worker); an `https` address otherwise (`http` only for a local one, never in production) |
| `VITE_OVERSIGHT_MAP_STYLE_LIGHT` | build | no | CARTO Positron | the light map style document: `https`, no key in the address (`src/functions/map-config.function.ts` is the only reader) |
| `VITE_OVERSIGHT_MAP_STYLE_DARK` | build | no | CARTO Dark Matter | the dark map style document, same rules |
| `VITE_OVERSIGHT_BUILD_ID` | build | no | the commit's short id, else `dev` | the build id support asks for; `vite.config.ts` fills it from `OVERSIGHT_BUILD_ID` or `GITHUB_SHA` |
| `VITE_OVERSIGHT_SENTRY_DSN` | build | no | unset | the public DSN of the error reporter (`src/lib/sentry.ts`): `https://<public key>@<host>/<project>`, never a secret key; unset reports nothing |
| `API_ORIGIN` | Worker | yes | none | the Encore API the proxy forwards to |
| `AUTH_ORIGIN` | Worker | yes | none | the Academorix sign-in host the browser is sent to |
| `ENVIRONMENT` | Worker | yes | `local` | `local`, `demo`, `staging` or `production`; `demo` is never indexed and never asks the API about a host |
| `BUILD_ID` | Worker | no | unset | sent as `X-Oversight-Build` on every response |
| `MAP_TILE_ORIGINS` | Worker | no | CARTO's two origins | the origins of the map's style, tiles, glyphs and sprite (Content-Security-Policy `connect-src` and `img-src`); change it with the two style variables |
| `OBJECT_STORE_ORIGIN` | Worker | no | unset | the object store that signed file links and published crests point to (`connect-src`, `img-src`); unset names none |
| `ERROR_REPORTER_ORIGIN` | Worker | no | unset | the origin of the DSN's host (`connect-src`); set it with `VITE_OVERSIGHT_SENTRY_DSN`, or the browser refuses the reports |
| `EDGE_WORKER_SHARED_SECRET` | Worker | no | unset | the name of the optional secret binding the owner sets through Infisical; never a value in a file |

Development and QA flags that a deployment never sets: `VITE_OVERSIGHT_DATA` and `VITE_OVERSIGHT_DATA_<DOMAIN>` (the
per-domain switches, demo builds only), `VITE_OVERSIGHT_MOCK`, `VITE_OVERSIGHT_MOCK_SERVICES`,
`VITE_OVERSIGHT_ALL_LOCALES`.

### What a host's pages carry

The Worker (`src/worker/headers.ts`) is the one source; `public/_headers` is the static-only fallback (never indexed, the
default policy) for a deployment that serves the files without it.

| Header | Value |
| --- | --- |
| `Content-Security-Policy` | `default-src 'self'`; `script-src 'self'` (no inline script, no eval); `style-src 'self' 'unsafe-inline'` (the theme engine and the component libraries write inline styles); `img-src 'self' data: blob:` plus the tile origins and the object store; `font-src 'self'` (fonts are files, never `data:`); `connect-src 'self'` plus the tile origins and the object store (the page never calls the API's own origin: `/api` is the proxy); `worker-src` and `child-src 'self' blob:` (MapLibre's worker); `object-src 'none'`; `base-uri` and `form-action 'self'`; `frame-ancestors 'none'` |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` |
| `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` | `nosniff`, `DENY`, `strict-origin-when-cross-origin`, camera, microphone and payment off, geolocation for the page itself only (`geolocation=(self)`: the presence lock and the map's locate button read the phone's position; no other origin may) |
| `X-Robots-Tag` | `noindex, nofollow` everywhere except the public register's pages on a register host whose authority chose to be listed (below) |
| `X-Oversight-Build` | the build id (`BUILD_ID`), when it is a plain id |
| `Cache-Control` | hashed `/assets/*`: `public, max-age=31536000, immutable`; the HTML (every page address) and `/build.json`: `no-store`; `/fonts`, `/people`, `/crests`: one day; any other file: revalidated; an answer of `/api`, `/auth`: `no-store`. A missing hashed file is a 404, never `index.html` |

**Indexing, by surface.** The Worker asks the API what a host is (`GET /public/sign-in/context?host=`, `realm.surface`
and `indexing`, five minutes kept per host, one minute when the answer is "nobody's") and only for the addresses that
could be listed. The officials' host, the portal, the demo, an unknown host, an API failure, every other page and
every other file are never indexable. The public register's pages (`/register`, `/register/<slug>`) are indexable on a
register host only when the authority chose it (`indexing: true`, default no); `robots.txt` is answered by the Worker
with the same decision. **Contract gap:** the sign-in context does not carry `indexing` yet (identity service), so
until it does every host is `noindex`.

**The build id** is the commit's short id: in the page (`<meta name="oversight-build">`), in `dist/build.json`
(`{ id, mode }`), on every response (`X-Oversight-Build`), on every error page beside the request id, and the release
tag of the error reporter.

**Errors.** `reportError` (`src/functions/error-reporting.function.ts`) is called by every error boundary, and `main.tsx` sends it
the faults nobody caught (an uncaught script error, an unhandled rejection). A build with `VITE_OVERSIGHT_SENTRY_DSN`
starts Sentry after the first paint (`src/lib/sentry.ts`; the SDK is its own chunk, never in the first load), and the
Worker allows the DSN's host with `ERROR_REPORTER_ORIGIN`; without a DSN nothing is reported. ADR 0008's rules are
code (`src/lib/error-scrub.ts`, tested): no user, IP, cookies, headers, bodies, query strings or fragments; an address
keeps its route words only (every other segment is `:id`); navigation is the only breadcrumb; messages lose emails,
ids, dates, numbers and tokens, and an `ApiError`'s message is withheld; tags are the boundary's area, a stale chunk,
the error's stable code and the server's request id. An answer the official can act on (refused, not found, a field
to fix) is not reported. The SDK's own global handlers, console capture, sessions, tracing and replay are off.

**Bundle.** The first load is measured by `packages/academorix/cli/src/core/scripts/check/oversight-bundle-budget.script.mjs` after each build (it prints which
mode it measured, the first load, the total of every language and the per-user figure: app code, English and the worst other language). One budget serves both modes: the production build is the smaller one, because the demo's screens,
the fixture and the sample words are not in it. The strings load in two parts (ACA-836: the core, English's preloaded with the page, and the rest each lazy
screen waits for; `src/build/catalogue-strings.plugin.ts`), a language loads when picked, the HTTP adapter and the demo's screens are chunks of their own, the record drawers, charts and the map load
when asked.

### Wrangler environments

| `--env` | Worker | Build mode | `ENVIRONMENT` | Notes |
| --- | --- | --- | --- | --- |
| none (local) | `academorix-oversight-dev` | either | `local` | `wrangler dev --port 3403`; the top-level `vars` point at a local API |
| `demo` | `academorix-oversight-demo` | `demo` | `demo` | `oversight-demo.academorix.com`, a Worker Custom Domain; no `API_ORIGIN` |
| `dev` | `academorix-oversight-dev` | `production` | `staging` | workers.dev only, against the staging API |
| `staging` | `academorix-oversight-staging` | `production` | `staging` | UAE staging (`academorix.online`); authority hosts are custom hostnames; origins are placeholders for the build lane to confirm |
| `production` | `academorix-oversight` | `production` | `production` | `academorix.com`; placeholders until the pilot's first authority |

Deploy each with `wrangler deploy --env <name> --var BUILD_ID:<commit short id>` after building in that mode. Never
deploy a build made with a `VITE_OVERSIGHT_MOCK*` flag.

### Installing the app and working offline

The inspector's pages work with no connection (AGENTS.md, "The inspector's tablet and app"). Two files make the app
installable: `public/manifest.webmanifest` (name, the Academorix brand icons, the dark default colours; `start_url` is
`/inspector`) and `public/sw.js`, a hand-written service worker with no dependency. A production build registers it as
`/sw.js?v=<build id>` (`lib/pwa.ts`: never the demo build, never the dev server, secure context only); the cache is named for
the build, a new worker waits until the last page of the old one is closed, and the old caches go when it takes over. It keeps
the app shell and the hashed files under `/assets` and the fonts, crests and icons; it never keeps an `/api` or `/auth`
answer, a write, another host (the object store's signed links) or any address that carries a signature. What an official
reads for offline work (the day, each visit's checklist) and what they did there (the outbox, the photos' bytes) lives in
The inspector host also asks for every inspector screen chunk and the Arabic words while there is signal (`lib/inspector-warm.ts`), so a first offline start can open any screen. IndexedDB under the app's own rules and is forgotten at sign-out once nothing waits. The Worker needs no change: `/sw.js` and
the manifest are static files, revalidated by the Worker's cache policy, and the security policy already allows
`worker-src 'self'`. To do: the Worker could answer `/manifest.webmanifest` per host from the sign-in context (name and the
authority's accent as `theme_color`); today the browser's bar takes the accent from the page (`meta theme-color`) and the
installed app's manifest is the default.

## How it is put together

| Part | Where |
| --- | --- |
| Mode and configuration | `src/functions/mode.function.ts` (`isDemo`, `config`, `buildId`) from `src/functions/config.function.ts` (pure, tested); a screen asks `isDemo ? <Demo /> : null` and never keeps a copy of it, so the bundler removes the other mode's branch |
| Data | `@academorix/oversight-api`: screens call its hooks. `src/functions/backend.function.ts` builds the client (`loadApi`, awaited before the first render) and is the only file that imports an adapter; the fixture is loaded only in a demo build, and a production build holds the HTTP adapter alone |
| Switches | `VITE_OVERSIGHT_DATA_<DOMAIN>=fixture\|http` per domain (default `fixture`); see the package README |
| Authority brand | `src/components/brand/brand.tsx`: one colour and a heading face from the session's authority, turned into tokens by `@academorix/theming`. Status colours, privacy marks and data colours are not part of a brand |
| Jurisdiction | `src/components/i18n/i18n.tsx`: the authority's profile decides the languages offered, the time zone and the words of its law. `useI18n().t` fills `{licence}`, `{Inspections}`, `{unit}`, `{minCount}` and the rest into every message |
| Strings | `packages/figentra/i18n/assets/lang/<code>/oversight.json` (keys `oversight.*`; `en` is the source, `ar` is complete, the other thirteen of the fifteen languages arrive from the translation run and may be partial; `oversight-coverage.json` is generated). `src/functions/locales.function.ts` is the one registry of the fifteen languages; how to add one: `apps/academorix/docs/src/internal/standards/oversight-languages.md` |
| Navigation | `src/functions/nav.function.ts`: the rail of board CcRail, one entry per built section, filtered by the sections the server granted; `nav.test.ts` checks the order, that nothing is listed twice and that every item has a route |
| Fonts | Barlow (UI, amounts), Barlow Condensed 800 and 900 italic (display and big figures), Geist and Geist Mono (codes and references; the two Mono files are copied into `public/fonts/files`, SIL OFL), Tajawal / Changa for Arabic, and per script (all self-hosted, `public/fonts/README.md`): Noto Sans Arabic (Urdu), Vazirmatn (Persian), Noto Sans Devanagari / Bengali / Malayalam / SC, Roboto and Roboto Condensed (Cyrillic) |
| Map | `src/components/map`: HeroUI Pro `Map` (MapLibre), lazy-loaded; tile styles only in `src/functions/map-config.function.ts` |
| Work surface | `src/components/work-surface/` (the folded rail, the top bar's view slot, the toolbar's panel toggles, `WorkSurfaceLayout` with the docked sidebar and aside and the phone's bottom sheet, the map controls, the shared hover of a list row and its mark) with its rules as pure functions in `src/functions/work-surface.function.ts`; `/map` is the one work surface (`AGENTS.md` rule 15 says which routes are and why) |
| Kit | `src/components/kit/kit.tsx`: band and level chips, the privacy marks, bands bar, page states |

The demo menu (top bar) signs in as another sample official, shows the sample world as the second
invented authority, and resets the demo. It exists only in a demo build, and only while the session comes from
the fixture adapter.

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

Outside the shell, with no sign-in (the academy's side and the demo host's page are the demo's only):

| Address | Screen |
| --- | --- |
| `/register`, `/register/:slug` | The public register |
| `/portal`, `/portal/report`, `/portal/api` | The academy portal, the quarterly report, the import API guide |
| `/academy-side/*` | The academy's side (sample pages of the academy's own console; demo build only) |
| `/inspector/*` | The inspector's app (visits, findings, outbox, account, a visit, a finding, a photo, the sign-off) |
| `/request-access`, `/request-access/invitation` | Request access and accept an invitation (both modes) |
| `/beta` | The demo host's invitation-code page (demo build only; production sends the address home). `/beta/request` and `/beta/invitation` redirect to the two addresses above in both modes |

The demo menu opens every side door above (register, portal, import API, academy's side, inspector
app, beta, pilot set-up, pricing), lists every sample official of the authority shown, switches the
authority, switches on the states of the product (first run and the others) and resets the demo:
"Reset demo data" returns the whole stored state of every domain to a fresh one.

## What the build lane needs

**Staging** deploys through `packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh` (ACA-2864): `bash packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh staging oversight`,
and `staging all` includes it. The script runs a production-mode build (`VITE_OVERSIGHT_MODE=production`,
`OVERSIGHT_BUILD_ID=<commit short id>`), then `wrangler deploy --env staging` with `BUILD_ID`, `API_ORIGIN`
(`https://staging.api.academorix.com`) and `AUTH_ORIGIN` (`https://staging.console.academorix.com`) as `--var`s.
**Production is off:** the script refuses `prod oversight` and leaves it out of `prod all`; dev, staging-aws and
preview refuse it too. `.github/workflows/frontends.yml` does not list `apps/oversight` in its push paths yet.

| What | Value |
| --- | --- |
| Package filter | `@academorix/oversight` |
| Checks | `pnpm --filter @academorix/oversight typecheck`, `lint`, `test`; `pnpm --filter @academorix/oversight-api typecheck`, `lint`, `test` |
| Build command | `pnpm --filter @academorix/oversight build` (Vite, then `scripts/check-no-fixtures.mjs --dist`, then `packages/academorix/cli/src/core/scripts/check/oversight-bundle-budget.script.mjs`). Demo: `VITE_OVERSIGHT_MODE=demo`; every other environment: `VITE_OVERSIGHT_MODE=production` and `OVERSIGHT_BUILD_ID=<commit short id>` |
| Output directory | `apps/oversight/oversight/dist` (static files; no source maps: `build.sourcemap` is `false`) |
| Wrangler config | `apps/oversight/oversight/wrangler.jsonc` |
| Deploy, demo address | `cd apps/oversight/oversight && pnpm exec wrangler deploy --env demo --var BUILD_ID:<id>` (Worker `academorix-oversight-demo`, a demo-mode build) |
| Deploy, dev | `cd apps/oversight/oversight && pnpm exec wrangler deploy --env dev --var BUILD_ID:<id>` (Worker `academorix-oversight-dev`, workers.dev only, a production-mode build) |
| Secrets | none for the demo address. An authority host may set the optional `EDGE_WORKER_SHARED_SECRET` binding (owner, Infisical first) |
| Environment variables | the demo needs none. A production Worker takes `API_ORIGIN`, `AUTH_ORIGIN`, `ENVIRONMENT` from `wrangler.jsonc` `vars` per environment (`staging`, `production` hold placeholders for the build lane to confirm), `BUILD_ID` as a `--var`, and optionally `MAP_TILE_ORIGINS` and `OBJECT_STORE_ORIGIN`; the whole table is under "Production mode" |
| Headers | the Worker sets them on every response (`src/worker/headers.ts`); `public/_headers` is the static-assets equivalent |
| Single-page fallback | `assets.not_found_handling: "single-page-application"` (deep links such as `/register/<slug>` open) |

Without `--env`, `wrangler deploy` reaches workers.dev only, never the demo address.

For an authority's own host (not the demo address) the build lane also needs:

- **Wrangler:** `wrangler.jsonc` now has `main: src/worker/index.ts`, the `ASSETS` binding with `run_worker_first`, and
  `env.staging` and `env.production` blocks (no `routes` yet). Build with `VITE_OVERSIGHT_MODE=production` (which is
  the HTTP adapter alone); never with a `VITE_OVERSIGHT_MOCK*` flag.
- **Hostnames:** an authority's `oversight.`, `register.` and `portal.` hosts are registered in the realm registry
  (tenancy `realm_hosts`, verified by DNS) and are custom hostnames of this Worker through Cloudflare for SaaS, as an
  academy's custom domain is (ADR 0014 section 7): the authority adds a CNAME and a TXT record; `*/*` zone routes
  or the SaaS fallback origin send them here. `*.localhost` names reach the local instance without DNS.
- **`/api` proxy:** nothing to set up beyond `API_ORIGIN`; the API does no CORS for an authority host.
- **The sign-in host:** its `/custom-host` page must hand back to `https://<host>/auth/callback` for an
  authority host (it does for any registered realm host), and an invitation page at `/authority-invitation`
  (the emailed link's `/authority-invite` too; built, ACA-2998 F22, spec 11.2).
- **CSP:** `connect-src 'self'` plus the map's tile origins and the object store; a new outside host is a binding
  (`MAP_TILE_ORIGINS`, `OBJECT_STORE_ORIGIN`), and `src/worker/headers.ts` and "Production mode" say which directive it joins.

### What the build lane must wire for production

None of it is in the repository yet (`.github` is the build lane's):

1. **`.github/workflows/frontends.yml`:** the path filter `apps/oversight/oversight/**`, `packages/oversight/api/**`,
   `packages/figentra/i18n/assets/lang/*/oversight.json`, `tools/ci/oversight-*`; jobs for the checks above, a build in each
   mode (`VITE_OVERSIGHT_MODE=demo` and `=production`, `OVERSIGHT_BUILD_ID` from `GITHUB_SHA`), the **bundle budget**
   (the build script runs it; the job also prints `--report`), the **accessibility scan** (`apps/oversight/oversight/__tests__/a11y/run.mjs`)
   and the authority-host journeys (`__tests__/e2e-auth/run.mjs`, mock mode).
2. **`packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh`:** a target `oversight` beside `operator`: build in the environment's mode, then
   `wrangler deploy --env <name> --var BUILD_ID:<id>`; `rollback-frontends.sh` gets the same target.
3. **DNS per authority:** the authority adds a CNAME for its `oversight.`, `register.` and `portal.` hosts to the SaaS
   fallback origin and the TXT record that verifies the host; nobody adds an Academorix record by hand.
4. **Cloudflare for SaaS custom hostnames:** the build lane creates the fallback origin once, registers each verified host
   as a custom hostname of the Worker `academorix-oversight` (and the staging one), and the realm registry (tenancy
   `realm_hosts`) holds the same hosts. The Worker's `routes` stay empty until the fallback origin exists.
5. **Secrets, by Infisical names only** (Infisical first, then the repository's sync scripts; never a direct `wrangler secret`):
   `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (path `/ci`), and the optional
   `EDGE_WORKER_SHARED_SECRET` (the owner sets it; the build lane gives it a path). The app and the Worker hold no other
   secret: the DSN of a future reporter is public configuration.
6. **Per environment:** the confirmed `API_ORIGIN` and `AUTH_ORIGIN`, `MAP_TILE_ORIGINS` once the tiles are self-hosted,
   `OBJECT_STORE_ORIGIN` once the object store has a host (the Worker also allows it as the source of published crests).
7. **Compliance:** the demo holds sample data only (`pii: none`). A production Worker serves real officials' work: the
   environments, the compliance line in `runway.yaml` and the DPIA (`apps/academorix/docs/src/internal/policies/dpia-oversight.md`) are the build
   lane's and the owner's to update.
8. **The identity service:** `GET /public/sign-in/context` should carry `indexing` (the authority's choice to list its
   public register); until it does every host is `noindex`.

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
(`src/functions/map-config.function.ts`). The Content-Security-Policy in `public/_headers` allows those two hosts
and nothing else, and no inline script. When the tile host changes, change both files.

## The demo address

Proposed address: **`https://oversight-demo.academorix.com`**.

It is a Cloudflare **Custom Domain** on the Worker `academorix-oversight-demo`, declared in
`wrangler.jsonc` (`env.demo`) the same way `ops.academorix.com` and `console.academorix.com` are
(`apps/academorix/docs/src/internal/runbooks/domains.md` §1b). **Nobody adds a DNS record by hand:** Cloudflare creates the
record and the certificate itself on the first deploy, because the `academorix.com` zone is on
the same account.

Who does what:

- **The build lane** wires CI and makes the first deploy (`wrangler deploy --env demo`).
- **The owner** says yes to the address and checks it. No secret and no value to give.

The owner's steps, in order:

1. **Agree the address.** Tell the build lane "yes, `oversight-demo.academorix.com`", or give
   another name. A different name is one line in `apps/oversight/oversight/wrangler.jsonc`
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

The demo is never listed in search (`X-Robots-Tag: noindex, nofollow` from the Worker, which also answers
`/robots.txt` itself; `ENVIRONMENT=demo` is refused before any host is asked). Anyone who has the address can open it: it shows invented data only.
