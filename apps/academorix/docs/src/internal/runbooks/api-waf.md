# WAF in front of the API (row 7.7)

`api.academorix.com` and `staging.api.academorix.com` are the Encore gateway (ADR-0014 §1). Cloudflare
sits in front only as DNS + WAF (the "Cloudflare only for DNS/static/WAF" rule) — no Worker in the API path.
The rules are code: `packages/academorix/cli/src/core/scripts/api/api-waf.script.mjs` (tests in `api-waf.test.mjs`), reviewed in PRs and
applied by a human.

> **Enterprise (ACA-2981, 2 Dec 2026).** The Cloudflare Managed Ruleset and the OWASP Core Ruleset now run on the
> whole zone from `infra/cloudflare/waf/` (wave f6, runbook [waf-enterprise.md](./waf-enterprise.md)), with a skip
> rule naming each provider webhook path exactly. Keep this script on its `free` form: `--plan pro` would run the
> same two rulesets a second time on the API host, and its `contains "/webhook"` skip is wider than f6's.

## What the rules do

| Phase | Rule | Why |
| --- | --- | --- |
| Custom rules | Block any method other than GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS | The API serves nothing else |
| Rate limiting | 300 requests / 10 s per IP per Cloudflare data centre → blocked for 10 s; webhooks excluded | Volumetric floor; the per-endpoint limits stay in `services/platform/service-kit/rate-limit.ts` and identity's auth limits |
| Managed rules (Pro plan only) | Cloudflare Managed Ruleset + OWASP core, webhooks skipped | Known exploit signatures |

Webhook paths (anything containing `/webhook`: Stripe, Resend, Didit, SMS, WhatsApp, Footbar) skip the
rate limit and managed rules: they are signature-verified in the handler and arrive in provider bursts.

On the Free plan the script writes the custom rule and the one rate-limit rule only; Cloudflare's Free
Managed Ruleset is already on for every zone. Re-run with `--plan pro` after upgrading the zone.

Only rules whose `ref` starts with `academorix-api-waf-<env>-` are touched; every other rule in the zone
(landing, other hosts) is kept in place. The auth and public AI rate limits and bot rules (ACA-2952 f2)
live beside them in `infra/cloudflare/edge-guard/` with refs `academorix-edge-guard--<env>--`; each
script keeps the other's rules.

## Apply (owner)

1. **Proxy the API host.** In Cloudflare DNS, switch `api` (and `staging.api`) to *Proxied* (orange
   cloud) — approve the exact record first (ADR-0014 §8) and note it in the domains runbook. SSL/TLS mode
   must be **Full (strict)**. Then check Encore Cloud → the app → Custom domains still shows the domain as
   active, and that `curl -I https://api.academorix.com/health` (any public endpoint) answers with a
   `cf-ray` header.
2. **Token.** The `/ci` `CLOUDFLARE_API_TOKEN` needs *Zone → Zone WAF → Edit* and *Zone → Zone → Read* on
   `academorix.com`; add those permissions in the Cloudflare dashboard if missing (value stays in
   Infisical, never in a file).
3. **Dry run, then apply** — staging first:

   ```bash
   pnpm academorix api waf staging                       # prints the rules
   infisical run --env=staging --path=/ci -- pnpm academorix api waf staging --apply
   infisical run --env=prod --path=/ci -- pnpm academorix api waf prod --apply   # add --plan pro on Pro
   ```

4. **Watch** Security → Events for the API host for a day; a legitimate client blocked by a managed rule
   gets a skip rule in the script (by path), never a dashboard-only change.

## Known limits

- **Origin bypass.** The Encore Cloud origin URL stays reachable without Cloudflare; Encore cannot
  restrict ingress to Cloudflare IPs today. The WAF stops casual and volumetric abuse, not a caller who
  knows the origin. Application-level limits stay the real control.
- **Client IP.** X-Forwarded-For's first hop is client-supplied. Encore Cloud's own ingress is a
  Cloudflare Worker (`cf-worker: encr.app` on staging traces), so every deployed request, proxied or
  straight to the origin, carries a Cloudflare-set `CF-Connecting-IP`; `clientIpFrom`
  (`services/platform/service-kit/rate-limit.ts`) keys limits on it and uses the first forwarded hop only without it
  (`encore run`, tests) or for a Worker subrequest (row 7.9).
- **Streaming.** Encore streaming endpoints use WebSockets; Cloudflare proxies them, but confirm with row 6.6.
- **Rollback.** Switch the DNS record back to *DNS only*; the rules then match nothing.
