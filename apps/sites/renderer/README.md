# @academorix/sites-renderer — academy websites

One multi-tenant Cloudflare Worker (Next.js through OpenNext) that renders every academy's public
website (ADR-0021, row 15.22). The request `Host` is the only input: `GET /sites/resolve?host=`
on the API returns the academy's branding and its **published** `SiteDocument`; every miss is a
404. Content is edited in the console's Website editor (`/website`, a work-surface page of the console shell;
Settings → Website is the overview) and is plain text in allow-listed sections — this app never renders HTML from content.

| URL                    | Serves                                                          |
| ---------------------- | --------------------------------------------------------------- |
| `/`, `/programs`       | the page in the site's default language                         |
| `/ar/…`, `/en/…`, `/ru/…` | the page in that language (falls back per text to the default) |
| `/robots.txt`          | per host; closed for unknown or `noIndex` sites and outside production |
| `/sitemap.xml`         | per host; indexable pages, one entry per language, with `lastmod` and alternates |

## Search and sharing (`src/functions/seo.function.ts`)

- **Only production is indexable.** With `ACADEMORIX_APP_ENV` other than `production`, every page
  is `noindex, nofollow` (`X-Robots-Tag` on every answer), `robots.txt` disallows everything
  (`User-agent: *` / `Disallow: /`, without asking the API) and the sitemap is empty. Staging's
  `<slug>-sites-staging.academorix.com` is never listed (ACA-2171).
- **One canonical host.** `sites/resolve` answers `primaryHost` (the academy's verified website
  custom domain when it has one, else the slug host). Canonical, `og:url`, hreflang (with
  `x-default`), the sitemap and JSON-LD ids are built from it, whichever host was asked. A second
  host still serves the pages; its `robots.txt` points at the primary host's sitemap.
- **AI crawlers** (GPTBot, ClaudeBot, PerplexityBot … `AI_CRAWLERS`) are named in `robots.txt` and
  follow the academy's "don't index" switch: blocked when it is on, allowed otherwise.
- **Share card:** the academy's image, else its logo (small card), else `public/share-default.png`.
  **Icon:** the academy's favicon, else its logo, else `public/icon-default.svg`. `theme-color`
  is the brand colour; `og:locale` is `en_AE` style from the academy's country.
- Nothing here reads anything but the published document and the academy's public branding. JSON-LD,
  meta tags, the sitemap and share images carry no person (`src/functions/ld.function.ts`, `src/functions/seo.function.ts`). The pages themselves
  show only the people the consent rules allow: a coach's first name and approved official photo with their
  own yes, a news post's author, gallery photos with consent (AGENTS.md PII rows for the website).

## Visibility (`src/functions/site-access.function.ts`, `src/components/site/holding.tsx`)

The academy chooses who sees its site in the console (Website → Visibility; marketing `site-visibility.ts`).
The API enforces it: `/sites/resolve`, `/sites/data`, `/sites/news` and the forms answer a site only when
it is live for this visitor. Every other mode is a miss there, and the app asks `GET /sites/holding?host=`
for the holding page, drawn on every path:

| Mode | Visitors see | Search |
| --- | --- | --- |
| `coming_soon` (a new academy's default, from sign-up) | logo, name, sport, contact, "Notify me when we open" (the site's question form) | noindex; robots.txt closed; no sitemap; no llms.txt |
| `password` | the password form; after a right password, the site | the same, also for an unlocked visitor (drawn as "don't index") |
| `live` | the site | as before |
| `maintenance` | "We'll be back soon" with the end time, if set | noindex; closed as above |

A password goes from the form to the Worker (`POST /~site-access`), which asks the API (`POST /sites/access`,
limited per network and site); a right one answers a signed value the Worker keeps in one `__Host-` cookie.
Only that value reaches the app (an internal header the Worker sets; the Cookie itself is dropped as always), and
the API checks it on every read. Preview protection only: a website never carries child data. Members with the
editor's preview grant see the real site in any mode through the editor's preview.

| Variable              | Where   | Value                                                 |
| --------------------- | ------- | ----------------------------------------------------- |
| `ACADEMORIX_APP_ENV`  | runtime | `staging` / `production` (wrangler `vars`)            |
| `ACADEMORIX_API_URL`  | runtime | the Encore origin (wrangler `vars`; local: Encore)    |
| `SITES_REVALIDATE_TOKEN` | runtime | Worker **secret**, set by the owner; the publish purge token (below) |

```bash
pnpm --filter @academorix/sites-renderer dev       # http://<slug>.sites.academorix.test:3010 (map it in /etc/hosts) with a local API
pnpm --filter @academorix/sites-renderer build:cf  # Worker bundle
pnpm --filter @academorix/sites-renderer smoke:cf  # run that bundle under local workerd with a stand-in API
```

`smoke:cf` (after `build:cf`) starts the built Worker with `wrangler dev` and a stand-in API on
localhost that serves one made-up academy, then checks: the home page in English and Arabic, a
missing page (404 with the server-rendered not-found view), `robots.txt`, the sitemap, the CSP
on every answer, no `Set-Cookie`, and that nothing of a visitor's Cookie / Authorization reaches
the API. No network, nothing deployed; `packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh` runs it between the
build and the deploy (`SKIP_WORKER_SMOKE=1` skips it).

A host with no published site (an address that was never an academy's, or an academy that has not
published) gets the neutral Academorix not-found page from the Worker (`src/functions/no-site.function.ts`, ACA-2261): a
404 in the visit's language with `lang` and `dir` set, light and dark, a link to academorix.com, and the
same bytes for every such host (no host, path or academy name in it).

**Running the built Worker locally (`preview:cf`).** Plain `pnpm run preview:cf` answers 404 for every
academy page: wrangler rewrites `Host` to the route's zone, and the process environment does not
override the wrangler `vars`. Give it the host and the variables on the command line (the shared
stand-in API is on 3161, the shared `next dev` on 3160):

```bash
pnpm --filter @academorix/sites-renderer preview:cf -- \
  --local-upstream <slug>.localhost:3160 \
  --var ACADEMORIX_API_URL:http://127.0.0.1:3161 \
  --var ACADEMORIX_APP_ENV:development \
  --var SITES_EMBED_FRAMING:dev
```

`--local-upstream` makes every `Host` reach the Worker as that one academy, so `dunes` and `ace` each
need their own run. `SITES_EMBED_FRAMING:dev` lets the local test page (`scripts/embed-host.mjs`) frame
the widgets; `SITES_WIDGETS=on` comes from `wrangler.jsonc`.

## The demo academies' sites, locally, from the backend

The demo academies' websites come from our own backend (owner, 15 Nov), never from static files
or Sanity. The dev seed loads them through the services, like an academy would: the website step
(`services/platform/identity/tenancy/src/database/seeders/dev-seed-website.seeder.ts`, content and records in
`services/platform/service-kit/seed/site-world.ts` and `site-content-*.ts`, pictures in
`services/platform/service-kit/seed/assets/site/`) adds each academy's website groups, coaches with approved
official photos and their own "show me" yes, weekly timetable, trial dates, pictures with their
people declared, news posts and a test widget key, then saves and publishes the site with the
editor's own save and publish.

| Academy | Slug | Site | Languages |
| --- | --- | --- | --- |
| Elite Sports Academy | `elite` | Bold, green; every page the boards show (home, programmes, a programme, branches, a branch, coaches, about, camps, news with posts, results, trial, register, terms, privacy) | en, ar, ru |
| Ace Tennis Club | `ace` | Night, purple | en, ar |
| Dunes Swim and Tennis | `dunes` | Clean, deep blue, Arabic first | ar, en |

Run the seed (it is idempotent: a second run changes nothing; a database seeded before the
websites existed gets them on the next run):

```bash
cd services && encore run --browser=never                      # API on http://localhost:4000
ACADEMORIX_API_URL=http://localhost:4000 pnpm --filter @academorix/backend seed:dev
# or only the academies, people and websites (no other areas):
curl -s -X POST http://localhost:4000/dev/seed -H 'content-type: application/json' -d '{}'
```

(`ace` has three letters, under sign-up's four-letter minimum; the resolver still reads it as a slug
host, `services/platform/identity/tenancy/src/modules/site/services/site-host.service.ts`.)

The local API serves a site on its slug host under the local apex, `<slug>.sites.academorix.test`
(`envConfig().sites.apex`), so `GET /sites/resolve?host=elite.sites.academorix.test&accept=v2`
answers Elite's published site. Two ways to open the sites:

- **`http://elite.localhost:3160`, `http://dunes.localhost:3160`, `http://ace.localhost:3160`**:
  start the stand-in with the local API behind it. It maps `<slug>.localhost` to
  `<slug>.sites.academorix.test` and passes `/sites/resolve`, `/sites/data`, `/sites/image` and
  the preview on to Encore: what the backend published wins; the sample answers only when the
  backend has nothing (or is down).

  ```bash
  DEV_API_UPSTREAM=http://127.0.0.1:4000 node apps/sites/renderer/scripts/dev-api.mjs 3161
  cd apps/sites/renderer && ACADEMORIX_API_URL=http://127.0.0.1:3161 ACADEMORIX_APP_ENV=development \
    SITES_WIDGETS=on SITES_EMBED_FRAMING=dev pnpm exec next dev --port 3160
  ```

- **Straight to Encore**, no stand-in: point the site at the API and use the slug hosts of the
  local apex (map them to 127.0.0.1 in `/etc/hosts`):

  ```bash
  # /etc/hosts: 127.0.0.1 elite.sites.academorix.test dunes.sites.academorix.test ace.sites.academorix.test
  cd apps/sites/renderer && ACADEMORIX_API_URL=http://127.0.0.1:4000 ACADEMORIX_APP_ENV=development \
    pnpm exec next dev --port 3160
  # http://elite.sites.academorix.test:3160, http://dunes.sites.academorix.test:3160, http://ace.sites.academorix.test:3160
  ```

  `<slug>.localhost` straight to Encore needs the local resolver to take `localhost` as a local
  slug apex (`services/platform/service-kit/env-config.ts` `SITES.local`, read by
  `services/platform/identity/tenancy/src/modules/site/services/site-host.service.ts`): not wired yet; use the stand-in or the
  `.sites.academorix.test` hosts until then.

On a lane of the build box the ports above are the lane's own range, never the fixed ones:
`$LANE_PORT_BASE` is Encore (`encore run --browser=never --namespace $LANE_NAMESPACE --port $LANE_PORT_BASE`),
and the web servers take base+1 to base+9: stand-in +1, `next dev` +2, the Worker preview +3, the
console +4, Ops +5 (for the sites-revamp lane: 4090, 4091 to 4095). Replace 4000, 3161, 3160 and
3165 in the commands here by them, and give the console `VITE_SITES_PREVIEW_ORIGIN` of the Worker
preview. The seed's widget test key allows `http://localhost:3160` only: start Encore with
`DEMO_WIDGET_ORIGINS=http://localhost:<next dev port>` (comma separated, local `http` origins only)
and reseed, or add the origin under Website, Widgets, Keys, Allowed sites.

`scripts/dev-api.mjs` stays the offline stand-in (no Encore): its sample is a copy of the same
sites for working on the pages without a backend. The widget test key the seed makes is a `test`
key for `http://localhost:3160` and the staging site (`https://<slug>.sites.academorix.online`);
find it in the console under Website, Widgets.

## Soft navigation (16 Nov 2026)

A click between two pages of one academy site swaps the page in the browser (the App Router's
client navigation) instead of loading a document: the header, fonts, stylesheet and the visitor's
theme stay, the page does not flash. Everything below is pinned by `scripts/__tests__/site-spa.test.mjs`, the
Worker smoke and `apps/academorix/journeys/src/__tests__/journeys/sites-revamp-06-soft-navigation.spec.ts`.

| Rule | Where |
| --- | --- |
| One internal link: `SiteNavLink` (next/link). A `#fragment` on the page, `mailto:`, `tel:`, a download, the consent choices, the `:target` lightbox and every link that leaves the site (`ExtLink`) stay plain anchors; `check-owner-ui.mjs` fails on a plain internal `<a href>` (a reason goes in a `spa:` comment) | `src/components/site/nav-link.tsx`, re-exported by `kit.tsx` |
| The editor's preview (`/~preview/<token>/…`) and the widget frames stay documents of their own: `SiteNavLink` gives them a plain anchor (a frame is counted by its parent page and framable only by it) | `ctx.preview`, `ctx.embed`, the forms' `plain` |
| Language prefix, host-based academy and the `/_` rewrite work as for a document: the client asks the address the visitor sees, the rewrites run on the Worker | `next.config.mjs` |
| A new page starts at the top (a fragment keeps its fragment, Back and Forward keep the browser's scroll), focus moves to the page's heading, and a polite live region says the page title in the page's language (the title is the academy's own words; no frame phrase needed). Next's own assertive announcer is hidden: this one replaces it | `src/components/site/route-effects.tsx`, mounted in `src/app/[locale]/layout.tsx` (revamped site only) |
| The visitor's light / dark choice, the closed app banner and the phone menu hold across a page change (a language switch replaces `<html>`, so the stored theme is put back before paint; the banner hides before paint, since the pre-paint script does not run on a client render) | `route-effects.tsx`, `theme-switch.tsx` `applyStoredTheme`, `app/banner-enhance.tsx` |
| Prefetch: the main menu only, a full prefetch when the link is in view (production only); cards, footer, phone menu and language links fetch on press. `MENU_PREFETCH` in `frame.tsx` is the one switch (a prefetch is a server render of that page). The client keeps a prefetched page for 60 s, as long as `sites/resolve` is reused | `src/components/site/frame.tsx`, `next.config.mjs` `staleTimes` |
| Credentials: a data request or prefetch is a same-origin request like any other; the Worker drops `Cookie` / `Authorization` before the app runs, and `connect-src 'self'` is what lets Next's own requests through (nothing else is allowed) | `custom-worker.mjs`, `src/functions/edge-request.function.ts` |
| Caching: nothing shares a page across academies. A data answer (`RSC: 1`, `?_rsc=`) is `private` / `no-store`, varies on `rsc`, `next-router-state-tree`, `next-router-prefetch`, `next-router-segment-prefetch`, `next-url`, and is never a document (a miss, redirect or outage is an empty HTML answer, so the client loads the address itself). The academy is the `Host` header, the language is the path or the host's default; if a shared edge page cache is ever added, its key is host + path + query + those headers | `asRscAnswer` in `src/functions/edge-request.function.ts`, `custom-worker.mjs` |

## Hosts and cookies (ADR-0021 §4)

Slug hosts are on the interim apex under `academorix.com` (owner decision 2026-11-11):
`<slug>.sites.academorix.com` (production) and `<slug>-sites-staging.academorix.com` (staging, one
label under the zone so Universal SSL covers it, ACA-2171; through the edge Worker), by the zone
routes in `wrangler.jsonc` and `workers/platform/edge/src/functions/owned.function.ts`. `<slug>-sites-staging.academorix.com` is
staging's primary host (CTO ruling 27 Nov): the API names it as `primaryHost`, and the retiring
`<slug>.academorix.online` previews redirect to it, never the reverse. Production's console session cookie is
`Domain=academorix.com`, so browsers send it to these hosts. The Worker entry
(`custom-worker.mjs`, `src/functions/edge-request.function.ts`) drops `Cookie` and `Authorization` before the app
runs and any `Set-Cookie` on the way out; only `POST /api/revalidate` keeps `Authorization`.
Nothing in the app reads a cookie (`scripts/__tests__/site-edge.test.mjs`). The production cookie also
reaches the staging hosts (same parent domain), so the wrapper is the entry in every environment
and `build:cf` refuses to build without it (`scripts/check-worker-entry.mjs` checks the
wiring and runs the edge helpers on real requests).

Every answer carries a CSP (`connect-src 'self'`: a page cannot call the API), HSTS and `nosniff`,
plus `X-Robots-Tag: noindex, nofollow` outside production (`security-headers.mjs`; static assets
from `public/_headers`). Logos, favicons and share images may not point at our own hosts
(`httpsUrl`). On the API side a site host is never a trusted origin or callback
(`services/platform/identity/accounts/src/modules/identity/functions/site-origin-guard.function.ts`).

A host under an apex the sites have left (`envConfig().sites.formerApexes`) answers a permanent
redirect to the same path on the site's primary host.

## Page cache and publish purge

> **Off by default.** The KV / D1 page cache is built and bound only when the deploy runs with
> `SITES_PAGE_CACHE=kv` and the two bindings are uncommented in `wrangler.jsonc` (both
> environments). Until then every visit renders and reads `sites/resolve` through Next's own 60 s
> fetch revalidate, and `scripts/cache-bindings.mjs` creates nothing in Cloudflare.

A visit does not call the API: each host's `sites/resolve` answer is kept for 60 s in the
OpenNext cache (`open-next.config.ts`: KV `NEXT_INC_CACHE_KV`, tags in D1 `NEXT_TAG_CACHE_D1`),
tagged `site:<host>`.

When an academy publishes its website, marketing (`services/academorix/comms/marketing/src/modules/site/services/site-purge.service.ts`)
posts all of that academy's hosts to this Worker, and the next visit shows the new site:

```
POST <sites.purgeOrigin>/api/revalidate
Authorization: Bearer <token>
{ "hosts": ["<slug>.<apex>", "www.academy.example"] }
```

| Answer | When |
| ------ | ---- |
| 200 `{ revalidated: ["site:<host>", …] }` | the hosts' cache entries are expired |
| 400 | body is not `{ hosts }` with 1 to 50 valid host names |
| 401 | missing or wrong token |
| 503 | `SITES_REVALIDATE_TOKEN` is not set on this Worker |

The token is one random value in two places, both set by the owner, never in a file: the Worker
secret `SITES_REVALIDATE_TOKEN` (per Worker: `academorix-sites`, `academorix-sites-staging`) and
the API's Encore secret `SitesRevalidateToken`. `envConfig().sites.purgeOrigin`
(`services/platform/service-kit/env-config.ts`) is this Worker's address on a host we own. Without either, no
purge is sent and a publish shows when the 60 s window ends.

## Deploy

`pnpm academorix deploy frontends <staging|prod> sites`; `frontends.yml` runs it for
staging on every push to `main`. Before the deploy, `scripts/cache-bindings.mjs` finds or
creates the environment's KV namespace (`<worker name>-cache`) and D1 database
(`<worker name>-tags`) in the Cloudflare account and writes their ids into `wrangler.jsonc` of
the deploy checkout (not committed). The deploy token needs Workers KV Storage and D1 edit.

Owner steps before it goes live (row 3.14): proxied wildcard DNS records `*.sites` and
`*.sites-staging` on the `academorix.com` zone, a certificate covering
`*.sites.academorix.com` (Universal SSL covers one level only: an Advanced certificate), then the
deploy. Staging needs no certificate of its own: its hosts are `<slug>-sites-staging.academorix.com`,
one level under the zone (ACA-2171), so the `*.sites-staging` record is no longer used. Academies' own website domains stay off
(`envConfig().sites.domainTarget` is empty) until the zone routes them to this Worker. Optional: `envConfig().sites.purgeOrigin` and the
purge token in both places (without them a publish shows within 60 s). Later: buy the separate
sites domain and move (ADR-0021 §4).

## Day 1, everything on

Owner, 15 Nov: everything is enabled on day 1, in development, staging and production.

| Switch | Where | Default | Turns on |
| --- | --- | --- | --- |
| `sites.builder` | flag (`packages/academorix/api/src/core/flags.ts`) | on everywhere | the Website editor at `/website`, the v2 site document and its preview |
| `sites.renderer` | flag | on everywhere | the redesigned site, recorded at each publish |
| `sites.coedit` | flag | on everywhere | editing together (the shared live draft, `/website/sync`) |
| `sites.widgets` | flag | on everywhere | the console's widget set-up at `/website/widgets` |
| `SITES_WIDGETS` | `wrangler.jsonc` vars (production, staging, staging-aws) | `"on"` | the widget frames and loader on this Worker |
| `SITES_EMBED_FRAMING` | `wrangler.jsonc` vars (production, staging, staging-aws) | `"keys"` | frames open only by publishable key (allowed sites read from the API) or the console origin |

**Turning one off.**
- A flag, for one academy: a Platform Operator with `platform_config` sets it off on the academy's
  page in Ops (a tenant override, `config.setFlagOverride` with `layer: "tenant"`); for every
  academy, on Ops → Flags (`layer: "global"`). A reason is required and config keeps the history.
  No deploy. `sites.renderer` takes effect at the academy's next publish; the others on the next
  read.
- The widget frames on a Worker: set `SITES_WIDGETS` to `"off"` for that environment in
  `wrangler.jsonc` and deploy through CI; every embed path then answers 404 and pasted widgets show
  their fallback link. `SITES_EMBED_FRAMING` is never `"dev"` in a deployed environment.

## The redesigned site (v2)

Plan `cbc6fc6270:docs/plans/sites-builder-2026-11-12.md`, ADR-0021 §7. On for every academy from day 1
(`sites.renderer` and `sites.builder`, above); an operator can turn it off for one.

- **Which renderer.** `src/functions/site.function.ts` asks `GET /sites/resolve?host=…&accept=v2`. The API answers the
  classic document exactly as before unless the academy's live copy is v2; then `renderer: "v2"`
  and the public v2 document, which `src/functions/site.function.ts` keeps in `found.v2` and also turns into a
  classic-shaped shell (`classicShell`) so page lookup, SEO, hreflang, the sitemap, robots and the
  organization / breadcrumb JSON-LD work unchanged. Only the page body (`components/site/`, one file per section kind and
  generated page) and the layout branch on it. A Worker that doesn't send `accept=v2` is served the classic copy: deploy
  this Worker before the API.
- **Live data.** Programmes, schedule, trials, fees and branches read `GET /sites/data?host=`
  (`src/functions/live.function.ts`), never cached by the Worker (`no-store`). The answer carries only what the
  academy chose one by one, under the labels it typed. If it fails, those sections say "not
  available right now" and the page still answers 200 (no live JSON-LD).
- **Look.** `public/v3/site.css` (built by `scripts/build-css.mjs` from `styles/v3/*.css`; never edit
  the built file) and `public/v3/fonts/` (Barlow, Barlow Condensed, Geist, Geist Mono, Tajawal,
  Changa, Roboto, Roboto Condensed; OFL, licences beside them) are static files linked only by
  revamped pages, so a classic document does not change at all. Server components only; the phone menu, schedule groups and questions are
  `<details>`. Academy-typed links to other sites get `rel="nofollow ugc noopener noreferrer"`;
  section anchors are prefixed `s-`.
- **Checks.** `scripts/__tests__/site-v2.test.mjs` (view helpers, source guards); `smoke:cf` renders a classic
  academy and compares its whole document, `<head>` included, with `scripts/fixtures/classic-*.html`
  (taken from the build before v2 existed; `CLASSIC_SNAPSHOT=capture` retakes them — only when a
  classic change is intended; the comparison ignores how many `async` chunk tags Next writes and is
  otherwise byte for byte: the stored files are never reformatted and no formatter runs in the
  smoke), then renders a v2 academy and
  checks its scripts (only Next's own, learnt from the classic pages, JSON-LD, `/_next/` files and
  the one inline theme script `THEME_SCRIPT`, by its exact text) and the CSS / font budgets
  (stylesheet 100 KB raw / 17 KB gzipped; fonts per script). The stand-in API serves the platform
  word catalogue (`words`), without which the site answers 503.

## The editor's preview (Stage 3a, R1)

Plan §10. The console's Website editor frames the **draft** from this Worker, so the preview is drawn
by the same v2 components as the published site. Nothing answers unless the API knows the token,
and only the `sites.builder`-gated `POST /marketing/site/v2/preview` mints one (10 minutes, bound to
the academy, the member and one console origin; ended on sign-out, Publish and a permission change).

| URL | Serves |
| --- | --- |
| `/~preview/<token>/<path>` | the draft page, in the site's default language |
| `/ar/~preview/<token>/<path>` (`en`, `ru`) | the draft page in that language |
| `/preview-bridge.js` | the static bridge script (preview pages only) |

- **Route.** `next.config.mjs` rewrites the address to `app/site-preview/[locale]/[token]/…`. The
  rules are listed **after** the site's catch-all: Next and OpenNext apply every matching
  `beforeFiles` rule in turn, so they match what the catch-all made of the address (`/_/~preview/…`)
  and nothing rewrites their output again. A direct visit to `/site-preview/…` is an ordinary
  (missing) site path; `/_/~preview/<token>` reaches the route too, but outside the R1 path rule, so
  it keeps the site's own headers (unframable) and shows a token holder nothing more.
  `src/functions/preview-site.function.ts` asks `GET /sites/preview?host=` with the token in **`X-Preview-Token`**,
  never in a query, `no-store`; a malformed token is a 404 without a call. The answer is the draft's
  public view, its live data and the console origin; `not_found` (unknown, expired or ended token,
  another academy's host) is a plain 404 — the Worker does not fill it with the published site's
  not-found view. Our code never logs the path or the token; Cloudflare's request log records URLs,
  and the 10-minute token life is the accepted bound.
- **Headers (R1, `src/functions/preview.function.ts`).** Only for a pathname matching `^/(?:(?:en|ar|ru)/)?~preview/`
  **and** a 200 answer: `frame-ancestors <console origin>` in place of `'none'`, no
  `X-Frame-Options`, `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow` (in production
  too). The origin is the `data-console-origin` the page was rendered with (from the API answer),
  re-checked in the Worker against the environment's consoles: production `console.` /
  `<slug>.academorix.com` (the retired `app.` only redirects, so it never frames a preview), staging `staging.console.academorix.com`, development
  `http://localhost:<port>`. Never a site host, a path or a wildcard; anything else leaves the page
  unframable. Every other path and status keeps exactly today's headers (`custom-worker.mjs` sends
  preview paths down their own branch).
- **Bridge (`public/preview-bridge.js`).** Same origin (`script-src 'self'`), no inline script. It
  reads the console origin from `<html data-console-origin>` and uses it as the `postMessage` target
  and the only accepted `event.origin` (from the parent window only). Messages carry a type and a
  section id, never content:
  the console's shapes (`apps/academorix/console/src/components/website/website-model.ts`, `ToPreview` /
  `FromPreview`; change both together):
  - editor → preview `{ source: "academorix-editor", type: "select", sectionId: string | null }`
    (null clears) and `{ source: "academorix-editor", type: "reload" }` (after a save);
  - preview → editor `{ source: "academorix-preview", type: "ready" }` and
    `{ source: "academorix-preview", type: "select", sectionId }` (a click in a section) and
    `{ source: "academorix-preview", type: "academorix:escape" }` (an Escape press made inside the
    frame, which the console never hears there; sent to the same one origin, nothing of the key rides
    with it, and not when a menu or popover of the page already used the press).

  A section id is `^[a-z0-9_-]{2,24}$` (the domain's rule). Sections are found by comparing their
  `data-section` value with the id, never by building a selector. Selected is a solid outline; it
  survives the reload after a save in the page's own history entry (`history.replaceState`).
  Links in the draft don't leave it (only `#…` anchors move) and forms never submit.
- **Checks.** `scripts/__tests__/site-preview.test.mjs` (path rule, console origins, the header exception on a
  200 only, the Worker wiring, the rewrites applied as OpenNext chains them, the token in a header, the bridge's rules);
  `smoke:cf` runs a third academy: a valid token answers 200 with the R1 headers and only Next's
  scripts plus the bridge; a wrong or malformed token, a missing draft page and the host's published
  pages answer with today's headers exactly, and the published pages never load the bridge.

## Widgets

Study `03-embed-widgets`, boards `EmbedCatalogue`, `EmbedTrialHost`, `EmbedPopupHost`,
`EmbedFallback`. An academy puts its own site's lists on another website with one script and one
element per widget. **On in every deployed environment from day 1** (`SITES_WIDGETS=on` in
`wrangler.jsonc`); any other value makes every embed path a 404.

```html
<script async src="https://<slug>.sites.academorix.com/embed/v1/loader.js"></script>
<academorix-timetable look="card" theme="auto" lang="auto" mode="inline">
  <a href="https://<slug>.sites.academorix.com/timetable">Training times at the academy</a>
</academorix-timetable>
```

| URL | Serves |
| --- | --- |
| `/~embed/<widget>?v=1&look=&theme=&id=` (`/ar/…`, `/en/…`, `/ru/…`) | the frame: `timetable`, `programmes`, `open-day`, `trial`, `branches` |
| `/embed/v1/loader.js` | the loader (plain script, no dependencies, under 6 KB gzipped); version 1.1.0 and later ask the site for their words |
| `/embed/v1/words?lang=` | the loader's own words (buttons, the panel that says why a frame did not open) in one language, from the word catalogue; public, no cookie |
| `/embed/v1/frame.js` | the frame's script: height and ready messages, theme message |

- **Display only.** Each widget reads the first section of its kind on the academy's published site
  and the same `GET /sites/data` as the site (`components/site/widgets`), in its theme, `WidgetShell`
  and words (the site's word catalogue, `widgets` group). The trial widget is the hand-off: the next dates and a
  button to the academy's own booking link (or its `/trial` page) in a new tab, never a form. A 429
  from the API shows "too many requests" with the academy's phone; an outage the quiet line.
- **Framing (`src/functions/embed.function.ts`).** The Worker sends embed paths down their own branch
  (`custom-worker.mjs`): a 200 is never cached or indexed and stays `frame-ancestors 'none'` unless
  one rule opens it to the embedding page's ONE origin (the `Referer` origin, written on
  `<html data-parent-origin>` and checked again in the Worker): the publishable key's allowed
  sites as `GET /sites/widget-access` answers them, this environment's console origin (the set-up
  preview), or, locally only, `SITES_EMBED_FRAMING=dev` (exactly one `http://localhost:<port>` or
  `http://127.0.0.1:<port>` parent). Deployed Workers set `SITES_EMBED_FRAMING=keys`: no local
  exception, keys and console only.
- **Loader.** Finds the `academorix-*` elements, keeps the child link until the frame posts `ready`
  (after 4 s without it: a short panel above the link), builds a titled, sandboxed iframe
  (`referrerpolicy="strict-origin"`) in a closed shadow root and sets its height from `resize`
  messages. Messages: `{ source: "academorix-embed", v: 1, id, type, … }`, accepted only from that
  iframe's window and the sites origin (`ready`, `resize` with a number); the loader posts only
  `theme` back, to that origin; the frame posts only to its rendered parent, never `*`.
  `mode="button"` opens a native modal `<dialog>` (44 px close, Escape and the scrim close it, focus
  returns to the button; a bottom sheet on phones). No cookie, storage or request of its own.
- **Trying it.** `node apps/sites/renderer/scripts/embed-host.mjs [port] [site origin]` serves a made-up
  host page with every widget on `http://localhost:3175`. Frames show only behind the Worker entry
  (`pnpm preview:cf` with both variables set): under `next dev` every path keeps the site's
  `frame-ancestors 'none'`, so the page shows the fallback panels.
- **Checks.** `scripts/__tests__/site-embed.test.mjs`.

## Content control: every word comes from the backend (15 Nov 2026)

Code holds structure and behaviour only. Every word, fact, price or claim a visitor reads comes from
the backend: the academy's own document and records, or the platform's **word catalogue**
(`services/academorix/comms/marketing`, edited by Academorix staff in Ops, with a fixed list of phrases an
academy may reword in the Website editor).

- **Served with the site.** `/sites/resolve` (and `/sites/data`) carry `words` (per language, every
  phrase by its dotted key, the academy's own words and its trial setting already applied), `terms`
  (the trial free or priced, the VAT note: from the academy's records) and `policies`.
  `src/functions/site.function.ts` keeps the last good copy for an outage; `src/functions/words.function.ts` builds the groups the
  components read (`ctx.words.content`, `.forms`, `.live` …; `wordsFor(site.words, locale)`).
- **Keys.** `<area>.<path>` as the domain documents (`SITE_WORD_KEY`): the area is the group
  (`frame`, `labels`, `v2`, `live`, `content`, `booking`, `forms`, `widgets`, `news`, `results`,
  `sections`, `kinds`, `org`), a list item is its index, a counted word ends `.other` / `.few` …
  `src/types/words-types.type.ts` holds the shapes only; the test `scripts/__tests__/site-words.test.mjs` pins that the
  catalogue (`services/academorix/comms/marketing/src/database/seeders/site-words.json`, the first content) has every phrase
  the types declare, in en, ar and ru, with the same placeholders.
- **Claims.** A plain phrase never says "free", a price or a rate. A claim-bearing phrase has a
  neutral form and a `<key>.free` form; the server serves the free one only to an academy whose trial
  setting says free. A price is read from the record (`formatMoney`, `siteMoney`), the VAT note from
  `terms.vat`, a trial price from `terms.trial`.
- **Guard.** `scripts/check-no-copy.mjs` (part of `lint`) fails on a visible literal in JSX text, `alt`,
  `aria-label`, `title` or `placeholder`; a deliberate exception is a `no-copy: <reason>` comment.
- **Dashes.** No em dash anywhere. The en dash stays where it marks a range of numbers ("12–24",
  "{from}–{to}" in `content.showing` and `content.daysSpan`): it is a range mark, not a dash in a
  sentence. A sentence never uses it.
- **Languages offered.** One list decides them: the document's `locales` (the default always in it).
  The switcher, hreflang, the sitemap, the generated pages and the route itself (`localeEnabled`,
  `pageLocales` in `src/functions/seo.function.ts`) all follow it, so a language the academy switched off is never
  offered and its URL answers 404. A language that is enabled but whose page title is missing is not
  offered for that page.
- **Fonts (Latin, Arabic, Cyrillic).** Every web family has a metric-matched local fallback (`size-adjust`, `ascent-override`,
  `descent-override`, `line-gap-override`, in `src/styles/v3/00-fonts.css`) listed right after it in the font
  stacks, so the swap moves nothing; the layout preloads the two first-paint weights of the visited
  language. The app banner is drawn by the server and shown by the phone media rule; a tiny script
  (`src/components/site/app/banner-script.ts`) hides it before paint when it was closed.
- **The local stand-in** (`scripts/dev-api.mjs`) serves the same shape, built from the seed file.

## Offers, the announcement bar and the visitor's theme

- **Offers** (`src/components/site/sections/fees-offers.tsx`, `src/functions/offers.function.ts`): the fees section shows the
  offers the academy chose under the plans, as the API serves their terms (`SiteLiveSection.offers`):
  a card per offer with its pictogram, the academy's own name, the terms as one sentence, an
  "Applies to" chip and (while it runs) an "Ends" chip; an offer whose last day has passed sits under
  "Recently ended". The site never works a discount out.
- **Announcement bar**: checked against the request's time (`announcementState`), so a bar that has
  not started or has ended is not drawn; a link to an offer opens its card (`#offer-<key>`).
- **Visitor theme control** (`src/components/site/theme-switch.tsx`, `src/functions/site-theme.function.ts`): a System /
  Light / Dark control in the footer beside the languages and as a row in the phone menu, only while
  the academy's mode is `system`, the preset is not Night and `design.visitorThemeSwitch` is not off.
  The choice lives in `localStorage` only (never a cookie) and a tiny inline script applies it before
  first paint.

## Sections the boards redrew in wave 3h

- Open day (`sections/openday.tsx`, board EditorSectionOpenDay): a slim strip on the raised surface, the day
  as a date block, the "Open day" eyebrow, the title, one line with the day, the hours (Dubai time) and the
  place, the button at the end (under the words on a phone). The server leaves it out of the data outside
  its window (`showFrom`, `showUntil`, the end of its day) and the page re-checks against the request time.
- Form (`sections/form.tsx`, board EditorSectionForm): the eyebrow names the form, the title is a third-size
  heading, the words above are a small muted line. The enquiry form is drawn in place on `/contact` only (the
  security check's script is allowed on the form paths only, `security-headers.mjs`; kept so, see wave 3j); on any other page the
  section shows the same head and a button to the form's page. In place, the enquiry form has the guardian's
  name, an email and a mobile number side by side (one of them, or both), the branch (not asked when the
  section is for one branch), the programmes the academy ticked (`SiteLiveData.forms`; none named = every
  programme the site shows), an optional question, and "Send my request". The words after sending are the
  section's `doneText`.
- App (`sections/app.tsx`, board EditorSectionAppDownload): a compact band, words and badges at the start,
  the QR card at the end on computers; the app's icon above the words on phones. The full page with what
  families do in the app is the generated `/app` page.
- The Verified academy chip (header, phone menu, footer; `frame.tsx` `VerifiedChip`) is the summary of a
  native `<details>` popover "What this means": the catalogue's words (`content.verifiedAcademy*`,
  `verifiedMeans`, `verifiedHow`), the day it was last checked when the server sent one, and the link to how
  academies are verified. Server-rendered, no third-party script; Escape, a click outside and the scrim
  (phone sheet) close it and focus returns to the chip. No mark sent, no chip and no popover.
- Download and social post are one link card each; a download with no file is not shown. The file route
  (`src/app/site-download/[key]/route.ts`) caps the size twice: a declared length over the cap is a plain 404 before
  any byte is read, and a body with no length is counted while it streams and stopped past the cap (the visitor's
  download fails; nothing is buffered whole). The cap is 20 MB (the editor's limit); `SITES_DOWNLOAD_MAX_BYTES`
  can only lower it.
- Policy pages draw the safe subset (`src/functions/policy-text.function.ts`): `### heading`, `- list`, `**bold**`,
  `[words](https://… | mailto: | tel: | /page)`; never HTML.
- A priced trial shows its price under the Book a trial heading and in the sticky bar; a free one says
  nothing of money (the words are the catalogue's `.free` forms).
- A second local server beside the shared one: `NEXT_DIST_DIR=.next-e2e next dev --port 3170` with its own
  `node scripts/dev-api.mjs 3171` (no upstream), so the stand-in's sample data can be looked at without
  touching the shared server.

## Gap close in wave 3j

- Cloudflare Turnstile is the one third-party script and frame, on form paths only. It sees the visitor's IP
  address and browser signals outside the UAE (the marketing service also sends the IP and token to Cloudflare's
  `siteverify`); the exception is recorded in the plan (sites-builder R6) with its per-path CSP
  (`security-headers.mjs`); the ADR 0021 amendment and the owner's confirmation are still open. Every answer also carries
  `Permissions-Policy` (camera, microphone, geolocation, payment off) and `Cross-Origin-Opener-Policy: same-origin`.
- The form's check script stays on the form paths only (decision, 15 Nov night: recommended option). The
  board draws the register and question forms in place on Home; Home shows the section's head and a button
  to the form's page, so no third-party script loads on pages that are not forms
  (`security-headers.mjs` says how to widen it, and which tests pin it).
- The trial and registration done pages show a form section's "Words after sending" (`doneText`, the first
  such section of the site for that form) under the title, before the line about where the copy went.
- Download: the button uses the section's `label`. App section: `appStore`, `googlePlay` and `qr` switch
  the two badges and the QR card (on unless false). Partners: a tile without a logo shows the section's
  `icon` (a brand pictogram), else the award mark; a linked tile carries the external mark. A social post
  the server says is `gone` is one quiet line and the title (no card, no link).
- A programme card shows the team's latest result (`SiteLiveItem.latest`, `src/functions/latest.function.ts`): "Latest: won
  3 to 1 on 8 Nov", in the visitor's language with Latin digits, from the catalogue's three phrases.
- A hub's free address (the `<slug>` one) forwards to the hub's main address once its own domain is live
  (`PublicOrgHub.host`, a temporary redirect: `hubForwardTo` in `src/functions/seo.function.ts`).
- Policy text: `src/functions/policy-text.function.ts` uses the server's expressions for the address, the link and the
  heading (`policySafeHref`, `policyRichProblems` in `@academorix/domain`; a test compares the two
  files); bold may hold a link; a link that leaves the site carries the external mark.
- News posts draw the editor's italic, bulleted and numbered lists and quotes.
- Every phrase the site reads is in `services/academorix/comms/marketing/src/database/seeders/site-words.json` (the stand-in and the
  tests read it directly, nothing is added on the side).

## Fifteen languages (16 Nov 2026)

A revamped site can offer en, ar, hi, ur, bn, ml, fil, fa, ru, zh-Hans, fr, es, pt-BR, de and tr (owner's
order; NOTES `LANGUAGES-15-SITES.md`). The platform's table is `SITE_LOCALE_INFO` in
`@academorix/domain` (`site-locales.ts`); the sites app reads it through `src/functions/locales.function.ts` (type-only
imports, so the pure libraries and tests load it) and `locale-codes.mjs` (plain JS, for `next.config.mjs`
and `security-headers.mjs`); `scripts/__tests__/site-languages.test.mjs` compares the three line by line.

- **Routes.** English (the default) unprefixed, every other language under its exact code: `/hi`, `/ur`,
  `/zh-Hans`, `/pt-BR` … (`localeFor`). Another case of a code (`/zh-hans`, `/PT-BR`) is a permanent
  redirect (308, query kept) to the exact code: the Worker entry answers it first for every path
  (`canonicalLocaleRedirect`, src/functions/edge-request.function.ts), and the page route does the same under `next dev`. The language list is the document's enabled
  languages (`pageLocales`, `localeEnabled`); a **classic** site keeps en, ar and ru, serves no other
  prefix and does not change. hreflang, the sitemap, the language links, the preview and the widget
  frames (`/~embed/…`, `/embed/<code>/…`) and the Worker's edge paths all read the same list.
- **Switcher.** Two languages: the header's link to the other language. Three or more: the menu
  (`src/components/site/lang-menu.tsx`, sheet `public/v3/generated/lang.css`) in the header (8 px below its
  button, end-aligned). The footer and the phone menu list up to four side by side and open the menu above
  that (the footer's opens upward, the phone menu's is a row that opens in place). Each language is written in its own script,
  the visited one carries a check and the strong weight, never a flag.
- **Direction.** `dir` and `lang` on `<html>` and `<body>` from the language: rtl for ar, ur, fa. Mirroring
  follows `dir`; money and times stay left to right inside right-to-left text (`st-ltr`, `isRtl`).
- **Digits, dates, plurals.** Latin digits in all fifteen: `intl(locale)` (src/functions/intl.function.ts) gives the Intl tag
  with `-u-nu-latn` (Persian also `-u-ca-gregory`); English keeps en-GB order. "From … to …" and the
  list comma are per language in `src/functions/locales.function.ts`. Plural phrases read the language's CLDR category
  (`plural()` in src/functions/words.function.ts; ar zero to many, ru one few many, fr es pt-BR one many other, zh-Hans
  other); a category the catalogue has no text for reads `other`; a language with no phrase at all reads
  English (`wordsFor`).
- **Fonts (self-hosted, OFL, licences beside the files).** site.css keeps Barlow, Barlow Condensed (Latin),
  Tajawal and Changa (ar), Roboto and Roboto Condensed (ru). Every other script has its **own sheet**,
  linked by a page in that language only (`scriptSheetHref`; src/app/[locale]/layout.tsx and the widget
  frame layout): `script-deva` (hi, Noto Sans Devanagari), `script-beng` (bn), `script-mlym` (ml),
  `script-arab` (ur: Noto Sans Arabic, which has the Urdu letters Tajawal lacks; fa: Vazirmatn),
  `script-hans` (zh-Hans: the system CJK stack, no web font), `script-latx` (tr: the five letters Ğ ğ İ Ş ş,
  cut from Barlow's Latin Extended file, 1.3 KB a weight). Three static weights per script (400, 600,
  800), with the 400 file also serving 500 and the 600 file 700. Display type is upright 800 (Chinese
  700), no capitals, never slanted, no letter-spacing; the body line is 1.8 (Malayalam 1.85) at 17 px,
  Chinese 16 px on 1.7. The sources are `styles/v3/script-*/`, built by `scripts/build-css.mjs` like the
  other sheets; `smoke:cf` holds each script to its byte budget. A script with no metric-matched fallback
  swaps without one: the first-paint files are preloaded instead.
- **Widgets.** Loader 1.2.0 (`/embed/v1/loader.js`, pinned `/embed/v1.2.0/`) accepts `lang` of any of the
  fifteen (or the host page's own) and sets `dir` for ar, ur and fa; 1.0.0 and 1.1.0 stay pinned and
  unchanged. A widget frame declares its colour scheme from its mode (`light dark`, `light`, `dark`), so a
  dark widget has no opaque white canvas.
- **Dev stand-in.** `scripts/dev-api.mjs` serves the words shape for all fifteen (a phrase the seed lacks is
  absent: the app reads English). Elite offers all fifteen, Dunes ar / en / ur / fa, Ace en / de / fr / tr.
  `DEV_SAMPLE_TEXT=on` fills the twelve languages with sample sentences in their own script
  (`scripts/fixtures/sample-text.mjs`) for every platform phrase and every text of the sample documents:
  `NEXT_DIST_DIR=.next-e2e next dev --port 3170` with `DEV_SAMPLE_TEXT=on node scripts/dev-api.mjs 3171`.
