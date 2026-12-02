# Edge

Two things live at the edge of `academorix.com`:

1. **The edge Worker** (ACA-2088, `workers/platform/edge`): one Worker in front of every app host.
2. **The API edge** (row 6.6): WebSockets and `/config/bootstrap` caching in front of Encore. See
   [The API edge](#the-api-edge-websockets-and-configbootstrap-caching-row-66) below.

> **`X-Academorix-Edge` is informational only.** It tells a person or the host check that the edge answered; no app may trust it for anything (routing, auth, tenancy or logging decisions). Anyone can send it.

## The edge Worker (ACA-2088)

Before the edge Worker, the zone worked through route precedence. The console Worker owns
`*.academorix.com/*` and `*/*`. Every other app attaches a Custom Domain, and its host also needs a
"no-Worker" exclusion route, or the console catches it (ACA-2032). The edge Worker replaces that with
one table in code.

- **Table:** `workers/platform/edge/src/functions/table.function.ts` maps each host to an app. It is pure and tested.
- **Service bindings:** the edge hands the request, unchanged, to the app's Worker. The app sees the
  original URL, headers and body. The edge reads only the host. It logs and stores nothing.
- **Owned list:** `workers/platform/edge/src/functions/owned.function.ts` names the zone routes the edge owns, per environment. A
  host moves to the edge by adding one line there, and moves back by taking the line out.
- **Routes:** `workers/platform/edge/wrangler.jsonc` is the one place the routes are **declared**
  (`env.declared-production`, `env.declared-staging`: see [Declared routes](#declared-routes-aca-2088-step-1)).
  `packages/academorix/cli/src/core/scripts/deploy/cf-edge-routes.script.mjs` **attaches** the owned list after each edge deploy. The deployed
  blocks of `wrangler.jsonc` have no routes of their own: wrangler refuses a pattern that already
  exists for another Worker or for no Worker (the ACA-2032 exclusions), and it never hands a route
  back.
- **Staging and production** differ only in the table they read (`EDGE_ENV` in `wrangler.jsonc`)
  and in their owned list.

Why a zone route on the edge is enough: on this zone, a zone route wins over a Worker Custom Domain
for the same host. That is the ACA-2032 finding, and the reason exclusions exist. So when the edge
takes the route `<host>/*`, it serves the host at once, and the app's Custom Domain (with its DNS
record and certificate) stays in place underneath. Rollback is handing the route back.

### The table

Production (`academorix-edge`):

| Host | App | Worker (binding) |
| --- | --- | --- |
| `academorix.com`, `www.academorix.com`, `apps.academorix.com` (the apps store, ACA-2603) | web | `academorix-web` (WEB) |
| `app.`, `auth.`, `console.`, `go.academorix.com` | console | `academorix-console` (CONSOLE) |
| `help.academorix.com` | docs | `academorix-docs` (DOCS) |
| `docs.academorix.com` | none: **301** to `help.academorix.com`, path and query kept, answered by the edge | none |
| `ops.academorix.com` | ops | `academorix-operator` (OPS) |
| `pitch.academorix.com` | pitch | `academorix-pitch` (PITCH) |
| `<slug>.sites.academorix.com`, `<slug>.academorix.site` (one label) | sites | `academorix-sites` (SITES) |
| `support.`, `crm.`, `errors.academorix.com` | none: **404** from the edge until their apps exist (ACA-2119, ACA-2121) | none |
| `oversight-demo.`, `oversight.academorix.com` | none: **404**. Oversight is "Beta, by invitation": no production Worker and no OVERSIGHT binding (owner, 29 Nov) | none |
| `staging.academorix.com`, `apps-staging.`, `oversight-staging.academorix.com` | none: **404** (the staging edge serves them) | none |
| any host whose app has **no service binding** in the environment | none: **404** (`X-Academorix-Edge: unknown`), never a 5xx | none |
| `api.`, `staging.api.`, `downloads.`, `assets.`, `investors.academorix.com` | none: **404** if one ever arrives. They stay **out of the edge** (see below) | none |
| any other one label, `<slug>.academorix.com` | console (academy host) | `academorix-console` |
| an academy's own domain (Cloudflare for SaaS) | console, or sites by lookup (below) | `academorix-console` |
| a look-alike of ours (`academorix.com.evil.com`, `evilacademorix.com`, an `xn--` look-alike) | none: **404** | none |
| anything else (`a.b.academorix.com`, IPs, our other domains) | none: **404** | none |

Staging (`academorix-edge-staging`):

| Host | App | Worker (binding) |
| --- | --- | --- |
| `staging.academorix.com` | web | `academorix-web-staging` (WEB) |
| `staging.console.academorix.com` | console | `academorix-console-staging` (CONSOLE) |
| `staging.help.academorix.com` | docs | `academorix-docs-staging` (DOCS) |
| `staging.ops.academorix.com` | ops | `academorix-operator-staging` (OPS) |
| `<slug>-sites-staging.academorix.com` (one label under the zone, ACA-2171) | sites | `academorix-sites-staging` (SITES) |
| `apps-staging.academorix.com` (the apps store) | web | `academorix-web-staging` (WEB) |
| `oversight-staging.academorix.com` (Oversight, staging only) | oversight, **pending**: no binding while its Worker is missing, so **404** (see "Pending Workers") | none yet (`academorix-oversight-staging`, not in the account) |
| anything else | none: **404** | none |

Every staging host goes through `academorix-edge-staging`. The apps store and Oversight hosts are one
label under the zone, like the staging sites (ACA-2171): Universal SSL and the proxied
`*.academorix.com` record cover them, so they need no DNS change and no certificate. (A two-level
`staging.apps.` would need its own certificate.) Pitch has one Worker and no staging host. Staging has
no host map either, so it has no slug hosts and no custom domains. A service binding to a Worker that is
missing from the account fails the whole deploy, so every Worker the edge binds must exist before the
edge deploys; the pre-deploy check below stops a deploy that would fail this way.

**Pending Workers (ACA-2088, staging deploy fix, 29 Nov).** `academorix-oversight-staging` is not in
the account, and the staging deploy failed on its binding. Until it exists, `PENDING_WORKERS` in
`src/table.ts` lists `oversight` for staging, and:

- `workers/platform/edge/wrangler.jsonc` has **no `OVERSIGHT` binding** in staging (and none in production: Oversight is
  "Beta, by invitation", owner 29 Nov). Staging has no `PITCH` binding either: Pitch has one Worker and no
  staging host;
- `oversight-staging.academorix.com/*` is **declared** in `env.declared-staging` and catalogued in `ROUTES`
  (its fallback is no Worker, never a Worker that is not there), but **not attached**: it is not in
  `src/owned.ts`, so `cf-edge-routes.mjs` does not point it at the edge and `edge-host-check.mjs` does not probe it;
- its row in `test/host-matrix.json` and its runner spec `test/browser/oversight-staging.academorix.com.json`
  are removed (the spec expects the Oversight app, not a 404);
- the table keeps the host as Oversight's, so if a request ever reaches the edge it answers the branded 404
  with `X-Academorix-Edge: unknown`, never the console.

Bringing Oversight back to staging is one change, after its Worker is deployed: add
`{ "binding": "OVERSIGHT", "service": "academorix-oversight-staging" }` to `env.staging.services`, put
`"oversight-staging.academorix.com/*"` back in `OWNED.staging`, set the route's fallback in `ROUTES` to
`academorix-oversight-staging`, restore its matrix row and browser spec, and take `oversight` out of
`PENDING_WORKERS`. The tests fail until all of it agrees.

**A binding with no Worker, in code.** If a host resolves to an app whose service binding is absent from the
Worker's environment (not bound in `wrangler.jsonc`, or not a Fetcher), the edge answers the same branded 404
(`X-Academorix-Edge: unknown`). It never throws and never answers a 5xx, and no other app or the console is
asked. This is the safety net for a binding removed on purpose or by mistake; the pre-deploy check is what
catches a binding to a Worker that does not exist.

**Branded 404.** An unknown, reserved or excluded host gets a full-page 404 drawn by the edge: the
brand's `error` drawing, "Page not found" and one link to the website, in English or Arabic by
`Accept-Language` (right to left in Arabic), light and dark, with the security headers of ADR 0014 §9
(CSP with `frame-ancestors 'none'`, HSTS, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
It never echoes the host or the path, and it is never the console. The drawing is a copy of the sites
Worker's `outage/art.json` entry; a test fails when they differ.

**Hosts that stay out of the edge.** `api.`, `staging.api.`, `downloads.`, `assets.` and `investors.`
(`EXCLUDED_HOSTS` in `src/table.ts`): the edge owns no route for them in any environment, each is in
`ROUTES` with `excluded: true` and no Worker to fall back to, and `workers/platform/edge/wrangler.jsonc` names the
same list (`EDGE_EXCLUDED_HOSTS`). A request for one that still reaches the edge gets the 404 page
(`X-Academorix-Edge: excluded`), never an app and never the console's academy-host catch-all. When the
catch-alls move (step 4), each of them keeps its own route or Custom Domain; a test pins the list.

**`X-Tenant-Hint` (ADR 0014 §5).** The page of an academy host sends the header on its API calls, and
the server takes it only for a tenant the caller belongs to. The edge never makes a hint up: the public
tenant id comes from the API's Bootstrap Config (the edge knows a slug at most), and the console's
same-origin `/api` proxy forwards the page's own header, so overwriting it would break the per-tab
academy. The rule: the header the visitor sent reaches the console on an academy host (`<slug>.` or an
academy's own domain), and is **dropped** on every other host (landing, apps store, help, ops, pitch,
sites, the console's own `console.` / `auth.` / `go.` hosts and every staging host). Nothing is added.

**Unknown hosts.** In production, any other single label under the zone goes to the console. That is
what the console's `*.academorix.com/*` route does today. The console then decides: academy slug,
slug move (301) or reserved label (404, `apps/academorix/console/src/worker/hosts.ts`). Deeper hosts
(`a.b.academorix.com`) have no app and no certificate, so the edge answers 404. In staging every
unknown host is a 404.

**Custom domains.** Today every academy domain reaches the console (its `*/*` route), and website
custom domains are off (ADR-0021, review S2). The edge keeps that: an academy's own domain goes to the
console. When website domains are switched on, set `CUSTOM_HOST_LOOKUP` to `sites-resolve` in the
edge's `wrangler.jsonc`. The edge then asks the public `GET /sites/resolve?host=` (cached for 5
minutes). A 200 means a verified, live website domain, so the sites Worker serves it. Anything else,
or any failure, keeps the console.

Every answer the edge hands on carries `X-Academorix-Edge: <app>`. Its own 404s carry `reserved` or
`unknown`. The post-move check reads this header.

### What runs in CI

`.github/workflows/frontends.yml`, job `edge`, on a GitHub-hosted runner:

1. installs the edge app only, and runs its table tests;
2. **pre-deploy check:** `node packages/academorix/cli/src/core/scripts/deploy/cf-edge-bindings.mjs <env>` reads the services the deployed block of
   `workers/platform/edge/wrangler.jsonc` declares (the top level for production, `env.staging` for staging), lists the
   account's Workers with the deploy's own `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (read only; no
   new secret; nothing written to a file) and **fails early, naming every bound Worker that is missing**
   (`  OVERSIGHT → academorix-oversight-staging`), before anything is deployed. If the list cannot be read it
   fails too. Run it by hand with the same two variables before any manual edge deploy;
3. deploys the edge Worker (`wrangler deploy --env staging`, or the top level for production);
4. `node packages/academorix/cli/src/core/scripts/deploy/cf-edge-routes.script.mjs <env>`: each owned pattern points at the edge (a missing
   route is created; an exclusion or app route is pointed at the edge). Each route of the table that
   is not owned but still points at the edge goes back to its fallback;
5. `node packages/academorix/cli/src/core/scripts/deploy/edge-host-check.script.mjs <env>`: for each owned host, waits for the edge header,
   sends one warm-up request that is not judged (a cold isolate or origin connection), then sends
   10 requests. It fails on an answer that is not 2xx or 3xx (404 for reserved hosts; below 500 for
   website slug families), on an answer without the edge header, on a 90th percentile over 1500 ms
   (`--budget-ms`), or on a slowest request over 6000 ms (`--max-ms`). One slow request in ten is
   tolerated by the p90; a hang is still caught by the slowest (ACA-2183);
6. `node packages/academorix/cli/src/core/scripts/deploy/cf-host-routes.script.mjs academorix.com --check-only`: the ACA-2032 host check. No
   app host answers with the console.

### What runs on the box (staging; production deploy only)

`bash packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh staging edge` (box 1's frontends tool, target `edge`) runs the
same steps as the CI job, in the same order, with the route step made safe:

1. `cf-edge-bindings.mjs staging` (every bound Worker exists);
2. `wrangler deploy --env staging` in `workers/platform/edge`;
3. `cf-edge-routes.mjs staging --check-only`: prints the plan, writes nothing, and **refuses (exit 1)** on any
   refusal of the plan or on a plan that touches a **production pattern** (any pattern of `ROUTES.production`,
   including the hosts both tables share such as `api.`) or points a route at a production Worker
   (`refuseProductionTouch`, which also guards the real run and CI's);
4. only when step 3 passed, `cf-edge-routes.mjs staging` (the real run).

A failed step stops the rest: a failed deploy never reaches the routes, and a refused check never reaches the real
run. The target fails if any of them fails. The Cloudflare token comes through the tool's usual injection
(`vault`), never printed; the account id (an id, not a secret) is `/ci`'s `CLOUDFLARE_ACCOUNT_ID` or the one in
`workers/platform/edge/wrangler.jsonc`.

**Production is deploy only** (CTO ruling, 29 Nov 2026, ACA-2864): `bash packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh prod edge`
(box 1's `frontends-production-launch <sha> edge`, behind the deploy tool's production gates) runs
`cf-edge-bindings.mjs production` and `wrangler deploy --env ""` in `workers/platform/edge` (the top-level Worker, whose `routes`
are empty), then stops. It runs **no route command**, check-only or real: the script has no production route step
(`edge_routes` refuses anything but staging), and production's routes still move one host at a time through
`frontends.yml`, behind the owner's `/approve` (the cutover, step 4). Box 1's `everything` stays staging only.

**Every other environment** (`staging-aws`, `dev`, `preview`) is refused for target `edge` before any command runs:
no wrangler, no route command. The target is not part of `all`.

When it runs:

- **Staging:** every push to `main` that touches a frontend, and `workflow_dispatch` with env
  `staging` and target `all` or `edge`. Staging owns every staging host.
- **Production:** only `workflow_dispatch` with env `prod` and target `edge`, after the production
  region guard and the owner's `/approve` (`approve-production`). A production `all` run never
  touches the edge.

### Production order

**First, the maintenance move (ACA-2928, CTO ruling 30 Nov): `console.` and `ops.`.** Maintenance mode
is answered by the edge Worker, so the hosts it switches must go through the edge. These two move
first, together, ahead of help and sites; see [Maintenance move](#maintenance-move-console-and-ops-aca-2928).
The order below then applies to every other host.

Move one host per change, in this order:

1. `help.academorix.com/*`
2. `*.sites.academorix.com/*`
3. Console and website, with the rest: `academorix.com/*`, `www.`, `apps.`, `docs.`, `auth.`,
   `console.`, `go.`, `ops.`, `pitch.`, the reserved `support.` / `crm.` / `errors.`, and last the two
   catch-alls `*.academorix.com/*` and `*/*`. (`*.academorix.site/*` is on another zone: it stays declared
   until `cf-edge-routes.mjs` learns that zone.)

Oversight is not a production move: it has no production Worker (owner, 29 Nov). After launch it gets
its own binding and a table entry in one change.

A test enforces the order: nothing of a later step may be owned before every route of the earlier
steps (the maintenance move's two hosts are the only exception). If time is short, the minimum is
help and sites.

### Maintenance move: console and ops (ACA-2928)

**Hold:** prepared on `feat/aca-2928-prod-edge-routes-2026-11-30`, not landed. It lands only when the
CTO relays the owner's word. The holds of [First production move](#first-production-move-help) still
apply (ACA-2152 item 1 must have landed, every bound Worker must exist, and the edge must have been deployed once with an empty list),
and the maintenance KV namespace and cron are already in the production block of
`workers/platform/edge/wrangler.jsonc`.

The change (one pull request, high risk):

- `workers/platform/edge/src/functions/owned.function.ts` `production`: `"console.academorix.com/*"` and `"ops.academorix.com/*"`,
  the exact patterns of `ROUTES.production` (`workers/platform/edge/src/functions/table.function.ts`) and of
  `env.declared-production` (`workers/platform/edge/wrangler.jsonc`). Nothing else: `auth.`, `go.`, the academy
  hosts (`*.academorix.com/*`) and custom hostnames (`*/*`) follow in their own change after the watch.
- `workers/platform/edge/src/functions/detach.function.ts` `DETACH_PENDING.production`: `console.academorix.com` and
  `ops.academorix.com`. Both still have their app's Custom Domain (`apps/academorix/console/wrangler.jsonc`,
  `apps/academorix/ops/wrangler.jsonc`); the edge's zone route wins over it during the watch.
- No app `wrangler.jsonc` changes: neither host is a zone route of its app.

Deploy and check:

1. After it lands: `frontends` by `workflow_dispatch` on `main`, env `prod`, target `edge`. The owner
   approves on the approval issue.
2. In the job, the routes step names both moves and the host check passes for `console.academorix.com`
   (served by `console`) and `ops.academorix.com` (served by `ops`, Access still in front).
3. Run `box-secrets -- node packages/academorix/cli/src/core/scripts/deploy/edge-domain-check.script.mjs live production`: both hosts are
   listed as pending (Custom Domain underneath), nothing else.
4. Sign in on the console, open an academy page, and sign in on Ops: both answer normally (maintenance
   is off).

**The 24-hour rule.** Watch both hosts for 24 hours: their Better Stack status-page monitors stay green
and the console's and Ops's own errors stay flat. During the watch the Custom Domains stay. After the
watch: the owner detaches the two Custom Domains (Production: the cut-over plan, step 3), then Change B
takes the `custom_domain` entries out of `apps/academorix/console/wrangler.jsonc` and `apps/academorix/ops/wrangler.jsonc`
and both hosts out of `DETACH_PENDING.production`, in one change. A host that fails the watch is rolled
back (below): its line out of `owned.ts` and out of `DETACH_PENDING.production`, in one change, and its
Custom Domain serves it again.

Maintenance mode covers these two hosts only while just they are owned: `auth.`, `go.`, academy hosts
and custom hostnames still reach the console directly and are not switched until they move too.

### How to move one host

1. In `workers/platform/edge/src/functions/owned.function.ts`, add the route pattern to `production` (one line). Use the exact
   `pattern` from `ROUTES.production` in `workers/platform/edge/src/functions/table.function.ts`. If the app still has a Custom Domain
   on the host (the host is not a zone-route host), add the host to `DETACH_PENDING.production` in
   `workers/platform/edge/src/functions/detach.function.ts` in the same change; without it the repository check fails
   (see [One host, one owner](#one-host-one-owner-aca-2177)).
2. If the host is served by a **zone route** of its app rather than a Custom Domain (sites:
   `*.sites.academorix.com/*`; console: `go.`, `*.academorix.com/*`, `*/*`), take that route out of
   the app's `wrangler.jsonc` in the **same change**. Otherwise the app's next deploy fails with
   "Can't deploy routes that are assigned to another worker". A test checks this.
3. Open the pull request. It is high risk: two reads and a checker, then the merge.
4. Run `frontends` by `workflow_dispatch` on `main`: env `prod`, target `edge`. The owner approves
   on the approval issue.
5. Read the job: the routes step must name the move, and the host check must pass.
6. Watch the host for 24 hours: the Better Stack status-page monitors for that host stay green, and
   the app's own errors stay flat.

### Rollback (instant)

Take the line out of `owned.ts` and run the same `workflow_dispatch` (env `prod`, target `edge`).
The routes step hands the route back to its fallback:

- **no Worker** for a host with a Custom Domain (help, docs., the apex, www, app., auth.,
  console., ops., pitch.): the app's Custom Domain serves it again, as before the move;
- **the app's Worker** for a zone-route host (`academorix-sites`, `academorix-console`).

Only CI changes routes. Nobody edits a route in the dashboard.

### The 24-hour rule

The old way of serving a host stays in place until the host has been verified through the edge for
24 hours:

- **Custom Domain hosts:** the app's `custom_domain` entry stays in its `wrangler.jsonc` for the
  watch, and the host stays in `DETACH_PENDING` (`workers/platform/edge/src/functions/detach.function.ts`). That is tolerated for
  24 hours only, because the edge's zone route wins. After the watch the Custom Domain is detached
  (next section): it is no longer optional, and the repository check keeps the host on the list
  until it is done.
- **Zone-route hosts:** the route object itself stays. Only its Worker changes, and the fallback in
  `ROUTES` is the way back. After 24 hours, nothing more to remove.

### Staging academy sites: one label under the zone (ACA-2171)

Universal SSL covers `academorix.com` and `*.academorix.com` only. The old staging site hosts
`<slug>.sites-staging.academorix.com` are two levels deep, so no certificate covered them and the
host check failed with a TLS handshake error. Staging site hosts on this zone are now
`<slug>-sites-staging.academorix.com`: the edge owns `*-sites-staging.academorix.com/*` and the host
check probes `edge-check-sites-staging.academorix.com` (below 500, the sites Worker's 404 page). The
leading-wildcard route is more specific than production's `*.academorix.com/*`; if the check ever
reports the host as served by the console, that precedence did not hold.

The two-level route `*.sites-staging.academorix.com/*` is marked `retired` in `ROUTES` (src/functions/table.ts):
the edge never owns it again, and `cf-edge-routes.mjs` hands it back to `academorix-sites-staging`
if it still points at the edge. No new DNS record is needed (the proxied `*.academorix.com`
wildcard already covers the new hosts). Owner step, optional, Cloudflare dashboard: **Websites** →
`academorix.com` → **Workers Routes**, delete `*.sites-staging.academorix.com/*`, and delete the
proxied `*.sites-staging` DNS record if one exists.

**Primary host (CTO ruling 27 Nov).** `<slug>-sites-staging.academorix.com` is staging's primary
academy site host: the staging API resolves it (`envConfig().sites.apex` is the join apex
`-sites-staging.academorix.com`), and every staging site link, canonical and sitemap names it.
There is no redirect to `<slug>.academorix.online`: the `.online` previews and the two-level hosts
are former hosts that answer a permanent redirect to the primary host until they retire. Staging
site answers are never indexed (`X-Robots-Tag: noindex`, `robots.txt` `Disallow: /`). To check
after a staging deploy: `https://<slug>-sites-staging.academorix.com/` shows the academy's site, its
`robots.txt` disallows everything, and `https://<slug>.academorix.online/` answers 308/301 with
`Location: https://<slug>-sites-staging.academorix.com/`.

### One host, one owner (ACA-2177)

A host the edge owns must not also be a Custom Domain, or a second route, of another Worker. Two
attachments on one hostname work today only because a zone route wins over a Custom Domain on this
zone (ACA-2032). If that precedence ever flipped, traffic would skip the edge, including the Ops
Access check and the edge proof. On 23 Nov the four staging hosts were found attached twice, as
Custom Domains of their app Workers and as routes of `academorix-edge-staging`.

**The check** (`packages/academorix/cli/src/core/scripts/deploy/edge-domain-check.script.mjs`) fails when an owned host is also a Custom
Domain of another Worker, has a second route on it (any path, including a no-Worker exclusion), or
has its owned route pointing at another Worker. The catch-alls (`*.academorix.com/*`, `*/*`) are
never counted: a more specific route always wins over them, and they are the table's fallbacks.

- `pnpm academorix deploy edge-domain-check static <staging|production>` reads what the repository
  declares (every app's `wrangler.jsonc`). It needs no credential and runs in `pnpm academorix test ci`
  (`packages/academorix/cli/__tests__/deploy/edge-domain-check.test.mjs`), so a change that owns a host without detaching it fails
  before review.
- `box-secrets -- pnpm academorix deploy edge-domain-check live <staging|production>` reads what the
  zone has (Custom Domains and routes, read only). It needs `CLOUDFLARE_API_TOKEN` with Zone read and
  Workers Scripts read, and `CLOUDFLARE_ACCOUNT_ID`; the edge job's token already has both. Run it
  after each owner step below and after every host move.
- `workers/platform/edge/src/functions/detach.function.ts` lists the hosts whose Custom Domain is not detached yet. They are
  reported as pending and do not fail. A listed host that is no longer ambiguous does fail the static
  check (take it off the list in the same change that removes the app's `custom_domain` entry).
  Today: the four staging hosts. Production: `console.` and `ops.` once the maintenance move lands
  (ACA-2928), for their 24-hour watch only; later hosts the same way.

#### Staging: detach the four Custom Domains (owner, Cloudflare dashboard)

The edge's route already serves these hosts (checked live on 23 Nov: `x-academorix-edge: web |
console | ops | docs`), so detaching changes who answers only if the route were missing. One catch:
deleting a Custom Domain also deletes the DNS record Cloudflare made for it, and the edge route needs
a proxied record. So each host gets a proxied record by hand straight after. Do one host at a time and
start with `staging.help`; do not deploy `web`, `console`, `operator` or `docs` staging meanwhile
(a deploy of an app whose `wrangler.jsonc` still names the Custom Domain puts it back).

For each row: the app Worker, then the DNS name.

| Host | Worker | DNS name |
| --- | --- | --- |
| `staging.help.academorix.com` | `academorix-docs-staging` | `staging.help` |
| `staging.ops.academorix.com` | `academorix-operator-staging` | `staging.ops` |
| `staging.console.academorix.com` | `academorix-console-staging` | `staging.console` |
| `staging.academorix.com` | `academorix-web-staging` | `staging` |

1. Open <https://dash.cloudflare.com> and pick the **Academorix** account.
2. **Before:** run `pnpm academorix deploy edge-host-check staging`. It must pass for the host (served
   by the edge). Note the result.
3. **Workers & Pages** → click the Worker from the table → **Settings** → **Domains & Routes**.
4. Find the row of type **Custom domain** for the host. Click **⋯** → **Delete** → confirm.
5. At once: **Websites** → `academorix.com` → **DNS** → **Records** → **Add record**. Type `AAAA`,
   Name from the table, IPv6 address `100::`, Proxy status **Proxied** (orange cloud), TTL Auto →
   **Save**. (`100::` is the discard address; the proxy never connects to it because the edge route
   answers first.) If the dashboard refuses the record because one already exists, the delete in
   step 4 has not finished: wait a minute and add it again.
6. Open `https://<host>/` in a private window. It must load as before. For `staging.ops` the
   Cloudflare Access login still comes first: leave the Access application as it is.
7. Run `pnpm academorix deploy edge-host-check staging` again, then
   `box-secrets -- pnpm academorix deploy edge-domain-check live staging`. The host is no longer
   listed as pending.
8. Write down how long the host was unreachable between steps 4 and 5 (it should be seconds) and
   whether any private window showed an error afterwards. This is the rehearsal for production:
   **no production host is detached until all four staging hosts have been done and these notes are
   in the hand-over.**
9. After the fourth host, open the follow-up change in the repository (the owner does not edit
   files): the four `custom_domain` entries out of the `env.staging` blocks of `apps/academorix/landing`,
   `apps/academorix/console`, `apps/academorix/ops` and `apps/academorix/docs` (`wrangler.jsonc`), the four hosts out of
   `DETACH_PENDING.staging`, and the two tests that read those entries
   (`apps/academorix/docs/scripts/__tests__/edge.test.mjs`, the app-host count in `workers/platform/edge/src/__tests__/edge.test.ts`). Merge it
   before any of the four apps deploys again.

#### Production: the cut-over plan (ACA-2152 item 1 is the hold; this is its order)

Same order as the production moves (help → sites → console and website with the rest →
the catch-alls). Per host that has a Custom Domain:

1. **Change A** (the move): the `owned.ts` line and the host in `DETACH_PENDING.production`
   (How to move one host). Deploy the edge. The edge's route is live; the Custom Domain still sits
   underneath and the route wins. This is the tolerated state for 24 hours.
2. **Watch** 24 hours (the 24-hour rule).
3. **Owner, same dashboard steps as staging** (steps 3 to 8), for the host and its Worker (`academorix-docs`
   for help, `academorix-operator` for ops, and so on). The proxied `AAAA 100::` record keeps the name
   alive for the edge route. Use the unreachable time measured on staging to pick a quiet minute.
4. **Change B**: the `custom_domain` entry out of the app's `wrangler.jsonc` and the host out of
   `DETACH_PENDING.production`, in one change.
5. Run the live check; the host must not be listed.

Hosts with no Custom Domain need no detach: the zone-route hosts (`*.sites.academorix.com/*`,
`go.academorix.com`) change Worker only (How to move one host, step 2).

**The two catch-alls.** Today the console Worker owns `*.academorix.com/*` and `*/*` as zone routes
(`apps/academorix/console/wrangler.jsonc`: the first serves academy hosts, the second academies' own domains
through Cloudflare for SaaS). They move last, as zone routes, not as Custom Domains: the edge takes
each pattern over (the routes step points it at `academorix-edge`) and the console's
`wrangler.jsonc` loses both lines in the same change, as for any zone-route host. After that they
still exist and still send unknown single-label hosts and academies' own domains to the console, but
through the edge's table and its service binding (an academy's own domain to the sites Worker when
`CUSTOM_HOST_LOOKUP` says so). They are less specific than every host route above, so they never
count as ambiguity, and the fallback in `ROUTES` stays `academorix-console` (rollback hands them
back). The console keeps no public Custom Domain at the end: `app.`, `auth.` and `console.` are
edge-owned hosts and are detached by the steps above; its only door is the edge's binding.

### First production move: help

**Hold:** no production host moves until ACA-2152 item 1 has landed (the punycode overflow guard:
an overlong `xn--` label must answer 404, not 500). Staging is not held.

1. Make sure every bound Worker exists in the account: `academorix-console`, `academorix-docs`,
   `academorix-operator`, `academorix-web`, `academorix-sites`,
   `academorix-pitch`. A service binding to a Worker that doesn't exist fails the deploy;
   `node packages/academorix/cli/src/core/scripts/deploy/cf-edge-bindings.mjs production` checks the list and names any that is missing.
   Also make sure the `production` and `staging` GitHub Environments both have the
   `CLOUDFLARE_ACCOUNT_ID` secret (check the name only, never the value): the routes step looks the
   zone up by account id and stops with exit 2 without it.
2. One-time, with the production list still empty: run `frontends` on `main` with env `prod`,
   target `edge`, and approve it. This deploys the edge Worker with no routes. Nothing changes for
   visitors, and the routes step reports 0 changes.
3. The help change: add `"help.academorix.com/*",` to `production` in `workers/platform/edge/src/functions/owned.function.ts` and
   `"help.academorix.com",` to `production` in `workers/platform/edge/src/functions/detach.function.ts`, and nothing else (help has
   a Custom Domain, which the 24-hour watch tolerates).
4. Land it, run `frontends` (env `prod`, target `edge`), approve. Check in the job that
   `help.academorix.com` passes the host check, served by `docs`.
5. Watch for 24 hours. Then move sites the same way.

### Declared routes (ACA-2088 step 1)

`workers/platform/edge/wrangler.jsonc` is the one place the edge's routes are declared. Two blocks, `env.declared-production`
and `env.declared-staging`, list every route the edge can own, each with its zone. They are **declared, not
attached**: CI deploys the top level (production) and `--env staging` only, and a test pins that the
workflow and the package scripts never name a `declared-*` block. Attaching is `cf-edge-routes.mjs` from
`src/owned.ts`: staging attaches every declared route whose Worker exists (not Oversight's yet, see "Pending Workers"); production attaches **none** until step 4 (cutover
in a quiet slot, one host at a time, by CI). Wrangler cannot attach them itself, because it refuses a
pattern that already belongs to another Worker or to no Worker (the ACA-2032 exclusions).

`src/declared-routes.test.ts` keeps three lists in step: the declared routes, `ROUTES` in `src/table.ts`
(fallbacks and probes) and `OWNED` in `src/owned.ts` (what is attached). The production declaration is:
`academorix.com/*`, `www.`, `apps.`, `help.`, `docs.` (a 301 to help), `ops.`, `pitch.`, `auth.`, `console.`,
`go.`, the reserved `support.` / `crm.` / `errors.`, `*.sites.academorix.com/*`, `*.academorix.site/*` (zone
`academorix.site`), `*.academorix.com/*` (academy hosts) and `*/*` (custom hostnames, the Cloudflare for SaaS
fallback). Production bindings: CONSOLE, WEB, DOCS, OPS, SITES, PITCH. No OVERSIGHT.

### Staging host matrix (ACA-2088 step 2, box 2 browser runner)

`workers/platform/edge/src/__tests__/host-matrix.json` lists every staging host with its app, the statuses it may answer and the
security headers that app sets (each with the file that sets it: CSP / `frame-ancestors`, HSTS,
`X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`). `workers/platform/edge/src/__tests__/browser/<host>.json` is the
runner's spec for each host (format: the header of `/work/browser-runner/run-job.mjs`); it looks at the
page, signs in nowhere and uses no account. **Staging only; never run against production.** After the
staging edge is deployed, on box 2 (at most two jobs at once):

```sh
ssh build@academorix-box2 /work/browser-runner/browser-job submit workers/platform/edge/src/__tests__/browser/<host>.json
ssh build@academorix-box2 /work/browser-runner/browser-job wait <id>
```

The runner reads text and selectors, not response headers, so the headers are checked by
`node workers/platform/edge/src/__tests__/staging-headers.mjs` (plain GETs of the same hosts; it refuses a non-staging host):
it checks the status, `X-Academorix-Edge` (the app the matrix names; none for `staging.ops`, which Access
answers first) and every listed header. `apps/academorix/landing` sets no site-wide security header today and Ops sets only
`Referrer-Policy: no-referrer`, so the matrix requires none of the others there.
`src/host-matrix.test.ts` keeps the matrix, the staging table, the apps' header files and the specs in step.

### The generated edge table (ACA-3024, ADR 0084 section 9, wave E)

The host table, the routes and the attach plan are no longer meant to be written by hand. Each unit declares what
it needs from the edge in the `edge:` block of its own `runway.yaml` (the hosts it serves, its zone routes with
`probe`, `expect`, `fallback` and a state, redirects, reserved and excluded hosts, maintenance behaviour, Access;
schema `packages/academorix/cli/src/config/runway/runway.v2.schema.json`). One command turns every block into
`.generated/edge/`:

```
pnpm academorix gen edge            # write .generated/edge/
pnpm academorix gen edge --check    # fail on a stale or hand-edited file, or a wrong declaration
```

| File | What it is | Hand file it replaces (until its environment switches) |
| --- | --- | --- |
| `table.<env>.json` | the host table (`exact`, `families`, `redirects`, `excluded`, `reserved`, `slugApp`, `customDomains`), the routes, the maintenance sets, the platform suffixes | `TABLES`, `ROUTES`, `PENDING_WORKERS`, `EXCLUDED_HOSTS`, `SWITCHED_APPS`, `NEVER_SWITCHED`, `PLATFORM_SUFFIXES` in `table.function.ts` and `maintenance.ts` |
| `bindings.<env>.json` | the service bindings (app, binding, Worker) | `BINDINGS` and the `services` of `wrangler.jsonc` |
| `attach-plan.<env>.json` | the route catalogue with its fallbacks, and the `owned` patterns `cf-edge-routes` attaches | `OWNED` in `owned.function.ts` and `ROUTES` |
| `wrangler.declared.<env>.json` | the `declared-<env>` block (routes with their zone, `EDGE_EXCLUDED_HOSTS`) | the `declared-*` blocks of `wrangler.jsonc` |
| `manifest.json` | a version, a content hash, the owning unit of every host and pattern, every overlap | nothing yet |

**One host, one owner** runs at gen time (rule `E1` of `academorix check runway`, and `gen edge` itself). It fails when
two units claim one host, family, route pattern or the slug or custom-domain catch-all in an environment, and when a
wildcard of one unit (the console's `*.academorix.com/*`, `*/*`) covers another unit's host unless the wildcard's owner
lists it in `except` as `<owner unit>:<host>`. Cloudflare answers with the most specific route, so an `except` entry
says "yes, the narrower host belongs to its owner, on purpose". A new host of another unit in the zone therefore
fails the build until the console's block lists it. `host-matrix.json` carries a case for each overlap (`overlaps`).

**Ownership per environment is data.** A route's `state` (`owned`, `declared`, `retired`) is the one field per host
that says whether the edge attaches it; moving a host is one line in its unit's `runway.yaml`, then `gen edge`. An owned
route of a unit with no running environment (`environments.<env>` missing or `planned`; today Oversight on staging)
is refused (`E2`). A route's `fallback` is `custom_domain` or the name of a unit's Worker; any other name is refused.

**First-run gate.** The test `packages/academorix/cli/__tests__/deploy/edge-generated-parity.test.mjs` proves the generated
files say exactly what the hand lists say, in both environments (table, routes, owned set, bindings, declared blocks,
maintenance sets, and every host of `host-matrix.json` plus the slug, family, custom, look-alike and unknown cases), and that
the generated attach plan against today's attached set (the owned patterns on the edge, every other route at its fallback)
changes nothing. Toggling one host changes only that route in the attach plan.

**Not switched yet.** The edge Worker still reads its hand tables. The switch is one commit per environment, staging first
(ADR 0084 section 11, step 4): the edge bundles `.generated/edge/table.<env>.json`, that environment's hand entries go,
and `E3` (hand-written host lists, report only today) becomes blocking with the production commit. Production needs the
owner's approval. `DETACH_PENDING` is not generated: the ADR replaces it with the deploy job's read-only live read
(section 9.3), and custom academy domains stay a run-time Cloudflare for SaaS lookup.

### Where things are

| What | Where |
| --- | --- |
| Table, routes it can own, fallbacks | `workers/platform/edge/src/functions/table.function.ts` |
| Owned routes per environment | `workers/platform/edge/src/functions/owned.function.ts` |
| Worker, branded 404 page | `workers/platform/edge/src/main.ts`, `workers/platform/edge/src/functions/state-page.function.ts`, `workers/platform/edge/src/functions/state-art.function.ts`, `workers/platform/edge/wrangler.jsonc` (declared routes) |
| Staging host matrix, runner specs, header probe | `workers/platform/edge/src/__tests__/` |
| Tests | `workers/platform/edge/src/*.test.ts` (`edge`, `edge-router`, `declared-routes`, `host-matrix`), `packages/academorix/cli/__tests__/ci/edge-scripts.test.mjs` |
| Route takeover and hand-back | `packages/academorix/cli/src/core/scripts/deploy/cf-edge-routes.script.mjs` |
| Latency and error check | `packages/academorix/cli/src/core/scripts/deploy/edge-host-check.script.mjs` |
| One host, one owner check (static and live) | `packages/academorix/cli/src/core/scripts/deploy/edge-domain-check.script.mjs`, `workers/platform/edge/src/functions/detach.function.ts`, `packages/academorix/cli/__tests__/deploy/edge-domain-check.test.mjs` |
| ACA-2032 host check | `packages/academorix/cli/src/core/scripts/deploy/cf-host-routes.script.mjs` |
| Pre-deploy check: every bound Worker exists | `packages/academorix/cli/src/core/scripts/deploy/cf-edge-bindings.mjs`, `packages/academorix/cli/__tests__/ci/edge-bindings.test.mjs` |

## The API edge: WebSockets and `/config/bootstrap` caching (row 6.6)


Check it any time with `API_URL=https://staging.api.academorix.com pnpm academorix deploy edge-check`
(two GETs and one upgrade attempt, no writes). `EDGE_TOKEN` (a session bearer, never printed) turns
the WebSocket check into a full `101` test; without it a gateway `401` is the pass condition.

### What the probe found (2026-10-17)

| Check | `api.academorix.com` | `staging.api.academorix.com` |
| --- | --- | --- |
| DNS | CNAME `custom-domain.encr.app` (our record is DNS-only) | same |
| Served by | Cloudflare (`server: cloudflare`, `cf-ray`) — Encore Cloud's custom-domain zone, not ours | same |
| WebSocket upgrade on `/presence` | passes the edge; the Encore gateway answers `401` (no token) | same |
| `/config/bootstrap` | `Cache-Control: public, max-age=60` from origin, but `cf-cache-status: DYNAMIC` on every request | same |

**WebSockets: confirmed.** The upgrade reaches Encore through Cloudflare on both hosts; nothing to change.

**CDN caching: not active.** Cloudflare does not cache JSON by default (only static file extensions),
so the origin's `public, max-age=60` is ignored. The proxy in front of `api.` is Encore's
custom-domain zone, where we cannot add Cache Rules.

### To turn caching on (owner, Cloudflare dashboard)

1. In the `academorix.com` zone, switch the `api` and `staging.api` CNAMEs to **Proxied** (orange
   cloud, "orange-to-orange" in front of Encore's zone). Keep SSL/TLS mode **Full (strict)** and
   **Network → WebSockets** on (default). Re-run `edge-check.mjs` first to confirm WebSockets still pass.
2. **Caching → Cache Rules → Create rule** "API bootstrap":
   - When: `http.host in {"api.academorix.com" "staging.api.academorix.com"} and http.request.uri.path eq "/config/bootstrap" and http.request.method eq "GET"`
   - Then: **Eligible for cache**; Edge TTL **Use cache-control header if present** (origin sends 60 s);
     Browser TTL **Respect origin**; Cache key: **query string — include all** (the response depends on
     `platform`, `version`, `invite` and `workspace`).
3. Run `edge-check.mjs`: the cache line should read `MISS -> HIT`.

Why it is safe: the handler reads no cookie, bearer or AuthData, and sends `Vary: Accept-Encoding`
only (`services/platform/config/src/modules/config/actions/api.action.ts`). Every other path stays `DYNAMIC` because only this rule
makes anything eligible. `/me/config` is `private, no-store` and never matches the rule.

Trade-off to know: once cached, the per-IP bootstrap rate limit (`services/platform/service-kit/rate-limit.ts`) only
sees cache misses — that is the point (it shields the origin), not a gap. A release-policy change
reaches clients within 60 s plus the cache TTL; purge the URL prefix in Cloudflare for an urgent
forced update.

If proxying through our zone is not wanted (or Encore's zone refuses it), the alternative is to leave
`api.` DNS-only and accept origin-only caching: clients still honour `max-age=60` and the ETag/304
path, which already removes most repeat payloads.
