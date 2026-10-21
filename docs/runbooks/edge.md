# Edge: WebSockets and `/config/bootstrap` caching through Cloudflare (row 6.6)

Check it any time with `API_URL=https://staging.api.academorix.com node tools/scripts/edge-check.mjs`
(two GETs and one upgrade attempt, no writes). `EDGE_TOKEN` (a session bearer, never printed) turns
the WebSocket check into a full `101` test; without it a gateway `401` is the pass condition.

## What the probe found (2026-10-17)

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

## To turn caching on (owner, Cloudflare dashboard)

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
