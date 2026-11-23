# Edge

Two things live at the edge of `academorix.com`:

1. **The edge Worker** (ACA-2088, `apps/edge`): one Worker in front of every app host.
2. **The API edge** (row 6.6): WebSockets and `/config/bootstrap` caching in front of Encore. See
   [The API edge](#the-api-edge-websockets-and-configbootstrap-caching-row-66) below.

> **`X-Academorix-Edge` is informational only.** It tells a person or the host check that the edge answered; no app may trust it for anything (routing, auth, tenancy or logging decisions). Anyone can send it.

## The edge Worker (ACA-2088)

Before the edge Worker, the zone worked through route precedence. The console Worker owns
`*.academorix.com/*` and `*/*`. Every other app attaches a Custom Domain, and its host also needs a
"no-Worker" exclusion route, or the console catches it (ACA-2032). The edge Worker replaces that with
one table in code.

- **Table:** `apps/edge/src/table.ts` maps each host to an app. It is pure and tested.
- **Service bindings:** the edge hands the request, unchanged, to the app's Worker. The app sees the
  original URL, headers and body. The edge reads only the host. It logs and stores nothing.
- **Owned list:** `apps/edge/src/owned.ts` names the zone routes the edge owns, per environment. A
  host moves to the edge by adding one line there, and moves back by taking the line out.
- **Routes:** `tools/scripts/cf-edge-routes.mjs` applies the owned list after each edge deploy.
  The edge's `wrangler.jsonc` has no routes of its own. Wrangler refuses a pattern that already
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
| `academorix.com`, `www.academorix.com` | web | `academorix-web` (WEB) |
| `app.`, `auth.`, `console.`, `go.academorix.com` | console | `academorix-console` (CONSOLE) |
| `help.academorix.com` | docs | `academorix-docs` (DOCS) |
| `ops.academorix.com` | ops | `academorix-operator` (OPS) |
| `oversight-demo.academorix.com` | oversight | `academorix-oversight-demo` (OVERSIGHT) |
| `pitch.academorix.com` | pitch | `academorix-pitch` (PITCH) |
| `<slug>.sites.academorix.com` (one label) | sites | `academorix-sites` (SITES) |
| `support.`, `crm.`, `errors.academorix.com` | none: **404** from the edge until their apps exist (ACA-2119, ACA-2121) | none |
| `staging.academorix.com` | none: **404** (the staging edge serves it) | none |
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
| `<slug>.sites-staging.academorix.com` (one label) | sites | `academorix-sites-staging` (SITES) |
| anything else | none: **404** | none |

Staging has no oversight or pitch host on this zone: Oversight staging lives on
`academorix.online`, and pitch has one Worker. Staging has no host map either, so it has no slug
hosts and no custom domains.

**Unknown hosts.** In production, any other single label under the zone goes to the console. That is
what the console's `*.academorix.com/*` route does today. The console then decides: academy slug,
slug move (301) or reserved label (404, `apps/console/worker/hosts.ts`). Deeper hosts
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
2. deploys the edge Worker (`wrangler deploy --env staging`, or the top level for production);
3. `node tools/scripts/cf-edge-routes.mjs <env>`: each owned pattern points at the edge (a missing
   route is created; an exclusion or app route is pointed at the edge). Each route of the table that
   is not owned but still points at the edge goes back to its fallback;
4. `node tools/scripts/edge-host-check.mjs <env>`: for each owned host, waits for the edge header,
   then sends 10 requests. It fails on an answer that is not 2xx or 3xx (404 for reserved hosts;
   below 500 for website slug families), on an answer without the edge header, on a median over
   800 ms, or on a slowest request over 3000 ms;
5. `node tools/scripts/cf-host-routes.mjs academorix.com --check-only`: the ACA-2032 host check. No
   app host answers with the console.

When it runs:

- **Staging:** every push to `main` that touches a frontend, and `workflow_dispatch` with env
  `staging` and target `all` or `edge`. Staging owns every staging host.
- **Production:** only `workflow_dispatch` with env `prod` and target `edge`, after the production
  region guard and the owner's `/approve` (`approve-production`). A production `all` run never
  touches the edge.

### Production order

Move one host per change, in this order:

1. `help.academorix.com/*`
2. `*.sites.academorix.com/*`
3. `oversight-demo.academorix.com/*`
4. Console and website, with the rest: `academorix.com/*`, `www.`, `app.`, `auth.`, `console.`,
   `go.`, `ops.`, `pitch.`, the reserved `support.` / `crm.` / `errors.`, and last the two
   catch-alls `*.academorix.com/*` and `*/*`.

A test enforces the order: nothing of a later step may be owned before every route of the earlier
steps. If time is short, the minimum is help and sites.

### How to move one host

1. In `apps/edge/src/owned.ts`, add the route pattern to `production` (one line). Use the exact
   `pattern` from `ROUTES.production` in `apps/edge/src/table.ts`.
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

- **no Worker** for a host with a Custom Domain (help, oversight-demo, the apex, www, app., auth.,
  console., ops., pitch.): the app's Custom Domain serves it again, as before the move;
- **the app's Worker** for a zone-route host (`academorix-sites`, `academorix-console`).

Only CI changes routes. Nobody edits a route in the dashboard.

### The 24-hour rule

The old way of serving a host stays in place until the host has been verified through the edge for
24 hours:

- **Custom Domain hosts:** the app's `custom_domain` entry stays in its `wrangler.jsonc`. It is
  harmless, because the edge's zone route wins. Take it out only after 24 hours, and only once a
  proxied DNS record for the host exists that the owner manages by hand. Removing a Custom Domain
  also removes the DNS record Cloudflare made for it, and the edge route needs one. Until then,
  keep it.
- **Zone-route hosts:** the route object itself stays. Only its Worker changes, and the fallback in
  `ROUTES` is the way back. After 24 hours, nothing more to remove.

### First production move: help

**Hold:** no production host moves until ACA-2152 item 1 has landed (the punycode overflow guard:
an overlong `xn--` label must answer 404, not 500). Staging is not held.

1. Make sure every bound Worker exists in the account: `academorix-console`, `academorix-docs`,
   `academorix-operator`, `academorix-web`, `academorix-sites`, `academorix-oversight-demo`,
   `academorix-pitch`. A service binding to a Worker that doesn't exist fails the deploy.
   Also make sure the `production` and `staging` GitHub Environments both have the
   `CLOUDFLARE_ACCOUNT_ID` secret (check the name only, never the value): the routes step looks the
   zone up by account id and stops with exit 2 without it.
2. One-time, with the production list still empty: run `frontends` on `main` with env `prod`,
   target `edge`, and approve it. This deploys the edge Worker with no routes. Nothing changes for
   visitors, and the routes step reports 0 changes.
3. The help change: add `"help.academorix.com/*",` to `production` in `apps/edge/src/owned.ts`, and
   nothing else (help has a Custom Domain).
4. Land it, run `frontends` (env `prod`, target `edge`), approve. Check in the job that
   `help.academorix.com` passes the host check, served by `docs`.
5. Watch for 24 hours. Then move sites the same way.

### Where things are

| What | Where |
| --- | --- |
| Table, routes it can own, fallbacks | `apps/edge/src/table.ts` |
| Owned routes per environment | `apps/edge/src/owned.ts` |
| Worker | `apps/edge/src/index.ts`, `apps/edge/wrangler.jsonc` |
| Tests | `apps/edge/src/edge.test.ts`, `ci/scripts/edge-scripts.test.mjs` |
| Route takeover and hand-back | `tools/scripts/cf-edge-routes.mjs` |
| Latency and error check | `tools/scripts/edge-host-check.mjs` |
| ACA-2032 host check | `tools/scripts/cf-host-routes.mjs` |

## The API edge: WebSockets and `/config/bootstrap` caching (row 6.6)


Check it any time with `API_URL=https://staging.api.academorix.com node tools/scripts/edge-check.mjs`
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
only (`services/platform/config/api.ts`). Every other path stays `DYNAMIC` because only this rule
makes anything eligible. `/me/config` is `private, no-store` and never matches the rule.

Trade-off to know: once cached, the per-IP bootstrap rate limit (`services/lib/rate-limit.ts`) only
sees cache misses — that is the point (it shields the origin), not a gap. A release-policy change
reaches clients within 60 s plus the cache TTL; purge the URL prefix in Cloudflare for an urgent
forced update.

If proxying through our zone is not wanted (or Encore's zone refuses it), the alternative is to leave
`api.` DNS-only and accept origin-only caching: clients still honour `max-age=60` and the ETag/304
path, which already removes most repeat payloads.
