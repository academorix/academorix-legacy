# Domains runbook (ADR 0014)

Owner-approved DNS changes for `academorix.com` and the Cloudflare for SaaS setup behind academy
custom domains. Rows 20.15 and 20.27. Nothing here is applied by an agent: the owner approves each
record, then it is changed in the Cloudflare dashboard (or API) and ticked off below.

## 1. Workspace hosts `<slug>.academorix.com` (row 20.15)

| Record | Name | Content | Proxy |
| --- | --- | --- | --- |
| `AAAA` | `*` | `100::` (Workers placeholder) | proxied (orange) |

- The console Worker claims `*.academorix.com/*` (`apps/academorix/console/wrangler.jsonc`). Hosts with their
  own Worker Custom Domain (`www`, `console`, `staging`, `staging.console`) take precedence over the
  route. Check that `api.` and `staging.api.` (Encore) are **DNS only** (grey) or have their own
  records: an explicit record always wins over the wildcard, and a grey record never reaches a Worker.
- The free Universal SSL certificate covers `academorix.com` and `*.academorix.com` (one level).
- Encore CORS: add `https://*.academorix.com` to `allow_origins_with_credentials` in
  `services/encore.app` (identity's trusted origins already include it).
- Staging gets no workspace hosts until it has its own domain (`academorix.dev`, ADR 0014 §3); it
  uses `?workspace=<slug>`.

## 1b. Host map `console.` / `auth.` / `app.` (row 20.37, one host since ACA-2094)

- `console.academorix.com`, `auth.academorix.com` and `app.academorix.com` are Worker Custom Domains in
  `apps/academorix/console/wrangler.jsonc`. `console.` serves the console; `app.` stays attached only so the Worker can
  301 it to the same path and query on `console.` (`apps/academorix/console/src/worker/hosts.ts`). Do not detach `app.`:
  old emails, bookmarks, installed desktop builds and providers' return URLs still arrive there.
- The backend sends invitations to `console.` and reset links to `auth.` (`services/platform/service-kit/env-config.ts`);
  production's session cookie is `Domain=academorix.com` (`sessionCookieDomain`), shared by every host.
  Deploy the console Worker **before** the backend, so `console.` already serves when the first email names it.
- Passkeys use the registrable domain as the relying-party id (`academorix.com`), so no one re-enrols.
- Encore CORS (`services/encore.app`, edited by the owner): `allow_origins_with_credentials` must
  include `https://console.academorix.com`, `https://auth.academorix.com` and
  `https://*.academorix.com`; `https://app.academorix.com` stays in the list until tabs opened before the
  move are gone; `X-Tenant-Hint` is in `allow_headers` (row 20.38).
- Providers (owner, before the deploy; list in the ACA-2094 ticket): add the `console.` origins and return
  URLs next to the `app.` ones, never instead of them until `app.` has had no traffic for a while.

## 2. Academy custom domains — Cloudflare for SaaS (row 20.27)

1. Enable **SSL for SaaS / Custom Hostnames** on the `academorix.com` zone.
2. Create the fallback origin record and set it as the zone's fallback origin:

   | Record | Name | Content | Proxy |
   | --- | --- | --- | --- |
   | `AAAA` | `tenants` | `100::` | proxied |

   Academies point their CNAME at `tenants.academorix.com` (`CUSTOM_DOMAIN_TARGET` in
   `services/platform/service-kit/env-config.ts`).
3. Route custom hostnames to the console Worker: in Workers Routes add `*/*` → `academorix-console`
   only after confirming no other proxied host on the zone needs to bypass it (a route on `*/*`
   matches every proxied hostname that has no more specific route or Custom Domain).
4. Create an API token scoped to **Zone → SSL and Certificates → Edit** on `academorix.com` only and
   set it: `encore secret set --type production CloudflareApiToken` (value never in a file or chat).
5. Put the zone id (not a secret) in `CLOUDFLARE_ZONE_ID.production` in
   `services/platform/service-kit/env-config.ts`.

Until 4 and 5 are done, academies can add and DNS-verify a domain, and it waits at
"DNS verified" (no certificate is ordered).

## How a domain goes live

Added → **DNS verified** (TXT `_academorix.<host>` + CNAME to `tenants.academorix.com`, checked by
tenancy) → tenancy creates the Cloudflare custom hostname (HTTP DV, through the customer's CNAME) →
**Certificate issued** → **Live**. A cron re-checks every domain that is not live every 10 minutes
for its first 72 hours; "Check DNS" checks on demand. Removing a domain deletes the Cloudflare
custom hostname first.

## Signing in on a custom domain

The academorix.com session cookie can't reach `portal.example.com`, so the console Worker
(`apps/academorix/console/src/worker/custom-host.ts`) gives that host its own session (ADR 0014 §4):

1. `/sign-in` → `/auth/start`: the Worker keeps a PKCE verifier and `state` in a 10-minute
   `__Host-amx_pkce` cookie and sends the browser to `auth.academorix.com/custom-host`.
2. The sign-in host (signed in, or after signing in) calls `identity.authorizeCustomHost`: only a
   verified console domain of an academy the person belongs to gets a one-time code (60 s).
3. `/auth/callback` on the custom host: the Worker checks `state`, exchanges the code and verifier
   at `POST /identity/custom-host/exchange` and sets the host-only `__Host-amx_session` cookie.
4. The SPA on a custom host calls the API at `/api/*` on its own origin; the Worker forwards it to
   `API_ORIGIN` (`wrangler.jsonc` `vars`) with that session as the bearer. No cookie is passed
   either way.

Signing out on the auth host ends the custom-host sessions too, and so does removing the domain.
Nothing here needs an owner action beyond section 2.
