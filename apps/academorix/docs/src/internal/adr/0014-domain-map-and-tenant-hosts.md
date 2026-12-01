# 0014 — Domain map, tenant hosts, custom domains and per-tab academy context

- Status: Accepted
- Date: 2026-10-17
- Amended by: ADR 0050 (2026-11-16, the website revamp: see its sections for this record); ADR 0079 (2026-11-28,
  §6: a product app may own a path on every console host, served by its own Worker; Venue at `/venue/*`)
- Deciders: owner (confirmed 2026-10-17)
- Amended: 2026-11-22 and 2026-11-25 (owner, ACA-2094: "remove totally the app. we only have console"): one console host, `console.academorix.com`; `app.academorix.com` only 301s to it (see "Amendment: one console host" below)
- Amends: AGENTS.md rule 10 (per-request tenant hint); rows 20.15 and 20.27; `apps/console/figentra.yaml` hosts; `apps/console/src-tauri/src/auth.rs` apexes

## Context

Staff sign in at `console.academorix.com`; the workspace address shows `<slug>.console.academorix.com` (two
levels, not covered by a `*.academorix.com` certificate). There is no single host for sign-in screens, no
custom-domain flow, and the active academy is one per session, so two tabs on two academies overwrite each
other. The owner asked for AWS-style hosts and a Resend-style custom-domain flow.

## Decision

### 1. Production host map (`academorix.com`)

| Host | Serves | Cookie |
| --- | --- | --- |
| `academorix.com`, `www.` → apex | Landing (Next.js Worker) | analytics only, after consent |
| `auth.academorix.com` | Every sign-in screen: sign-in, sign-up, verify email, reset, passkey, 2FA, UAE PASS / Google / Apple callbacks; later the OAuth/OIDC provider for third parties | the session cookie is **set here** |
| `console.academorix.com` | The console with no academy chosen: academy picker, sign-up onboarding, invitations (the one console host, ACA-2094) | reads the session |
| `app.academorix.com` | Retired: a permanent 301 to the same path and query on `console.` | none |
| `<slug>.academorix.com` | One academy's console, branded before sign-in | reads the session |
| `api.academorix.com` | Encore gateway (unchanged) | — |
| `ops.academorix.com` | Academorix staff console (row 20.19) | **separate** host-only operator session, never the academy cookie |
| `go.academorix.com` | Short links and QR (rows 11.7, 20.21) | none |
| `help.`, `docs.`, `status.` | Help centre, public API reference, status page | none |
| Custom domain (`portal.example.com`) | That academy's console through Cloudflare for SaaS | its own host-only session (see 4) |

`app.academorix.com` 301-redirects to `console.academorix.com`, keeping path and query (old emails, bookmarks,
installed desktop builds and links keep working). Until 25 Nov 2026 this ran the other way round.

### 2. One level only, reserved slugs

- Tenant and sandbox hosts are always one label under the apex: `kouta.academorix.com`,
  `kouta-sandbox.academorix.com`. Never `kouta.console.…` or `kouta.sandbox.…` — the free `*.academorix.com`
  certificate covers one level.
- Slugs: `^[a-z][a-z0-9-]{2,30}[a-z0-9]$`, no `--`, not ending in `-sandbox`, and not in the reserved list
  (`www app auth api ops go help docs status mail email admin console dashboard billing support sandbox
  staging dev test cdn files assets static id sso login signin signup oauth webhooks ws`). The list lives in
  `@academorix/domain` and is checked by `tenancy` at slug creation and change. A changed slug keeps a
  301 from the old host for 90 days.

### 3. Non-production gets its own registrable domain

Staging uses a separate domain (proposed `academorix.dev`, owner to buy) with the same map
(`auth.academorix.dev`, `kouta.academorix.dev`, `api.academorix.dev`). A separate registrable domain means
staging cookies can never reach production and the one-level wildcard still works. Until it exists, staging
keeps today's `staging.*` hosts and tenant hosts are not offered there.

### 4. Sessions and cookies

- The session cookie is set by `auth.academorix.com` as `Domain=academorix.com; Secure; HttpOnly;
  SameSite=Lax` with the `__Secure-` prefix, so `console.` and every `<slug>.` host share one sign-in.
- `ops.` never accepts that cookie: operators sign in on `ops.` with a host-only `__Host-` cookie, 2FA or
  passkey required.
- **Custom domains** cannot share a cookie with `academorix.com`. They sign in by redirect: the custom host
  sends the browser to `auth.academorix.com/authorize?return=<host>&state&code_challenge` (PKCE); `auth.`
  checks the host is a verified custom domain of a tenant the person belongs to, and returns a one-time code
  (60 s, single use) that the custom host's Worker exchanges at `api.` for a host-only `__Host-` session
  cookie. Sign-out on any host revokes that session.
- Redirect targets after sign-in are an allow-list: our hosts plus verified custom domains. Anything else
  goes to `console.`.

### 5. Per-tab academy context (amends rule 10)

The academy for a request is resolved per request, not per session:

1. The console derives a tenant hint from its host (`<slug>.` or a custom domain; `console.` has none) and sends
   it as `X-Tenant-Hint: <public tenant id>` on every API call.
2. The `authHandler` accepts the hint **only** if the caller holds an active membership in that tenant;
   otherwise it falls back to the session's `active_tenant_id`. A hint for a tenant the caller does not
   belong to answers `not_found` on the endpoint (no existence leak), exactly like `switchTenant`.
3. The grants cache key stays `(userID, tenantID)`; `AuthData.tenantID` is the resolved tenant. RLS
   (`app.tenant_id`) is unchanged — it is still set from `AuthData`, never from the raw header.
4. `identity.switchTenant` still sets the session default used by `console.` and the mobile app.

So two tabs on `a.academorix.com` and `b.academorix.com` work side by side, which the session-only model
breaks. This is the same guarantee as the existing `X-Scope-Path` rule: a client header is a hint validated
against server-held grants.

### 6. Features are paths, not hosts

Dashboard sections stay paths under one academy host (`kouta.academorix.com/athletes`). A host per feature
would reload the SPA on every section change, multiply CORS and CSP origins, and split cookies, with no
isolation benefit. AWS splits hosts by account session and region, not by feature. Regional hosts are
revisited only with data residency (row 20.35).

### 7. Custom domains (Cloudflare for SaaS)

- Flow (Resend-style): add hostname → show records with copy buttons and per-record status (CNAME
  `portal.example.com → tenants.academorix.com`, plus the TXT ownership and certificate-validation records
  Cloudflare returns) → Verify button + background re-check every 10 min for 72 h → timeline
  *Added → DNS verified → Certificate issued → Live* → failure reason when stuck.
- `tenancy` owns a `custom_domains` table (tenant-owned, RLS) and calls the Cloudflare API with
  `secret("CloudflareApiToken")` (scoped to Custom Hostnames on the zone; value set by a human).
- Apex domains (`example.com` with no subdomain) are not supported in v1 (need CNAME flattening on the
  customer's side); the form says so.
- Removing a domain deletes the custom hostname and revokes its sessions.

### 8. Tooling

- Worker routes and custom domains of our own hosts: `wrangler` config in each app (reviewed in PRs).
- DNS records of `academorix.com`: changed through the Cloudflare API (MCP or dashboard) only after the
  owner approves the exact records; recorded in `apps/academorix/docs/src/internal/runbooks/domains.md`.
- Tenant custom hostnames: by the backend at runtime, never by hand.

### 9. Security headers on every host

HSTS with `includeSubDomains; preload` (after all hosts are HTTPS), CSP with explicit `connect-src`
(`api.` and the analytics hosts), `frame-ancestors 'none'` (except embeds we define), `Referrer-Policy:
strict-origin-when-cross-origin`, `Permissions-Policy` minimal. CORS on `api.`: our hosts + verified custom
domains, with credentials.

## Consequences

- One sign-in page to style, audit and rate-limit; passkeys bind to `auth.academorix.com` as the RP ID
  parent (`academorix.com`), so they work on every academy host. Custom domains use the redirect, so
  passkeys still work there.
- Rule 10 gains a validated per-request hint; the isolation test must cover "hint for a foreign tenant →
  not_found" and "hint absent → session default".
- Desktop (`auth.rs` apexes), mobile deep links, email links and `figentra.yaml` hosts move to the new map.
- Owner actions: buy the staging domain, enable Cloudflare for SaaS on the zone, create the scoped API
  token and set it with `encore secret set`, approve DNS changes.

## Rows

20.37 (host map + auth host + redirects), 20.38 (per-tab tenant hint), 20.15 and 20.27 (subdomains and
custom domains, now to this ADR), 20.39 (owner actions).

## Amendment: one console host (owner, 22 and 25 Nov 2026, ACA-2094)

The console has one host. `console.academorix.com` serves it and is the only address emails, the apps, the
brand definition, the website and the monitors name. `app.academorix.com` stays a Worker Custom Domain only to
answer every request with a permanent 301 to the same path and query on `console.` (Stripe's and the
providers' old return URLs included, since path and query are kept).

What does not change, and why:

- **Passkeys:** the relying-party id is the registrable domain (`rpId` `academorix.com`;
  `envConfig().passkeyRpId`), so a passkey made on `app.` or `auth.` works on `console.`. Nobody
  re-enrols.
- **Session cookie:** `Domain=academorix.com`, shared by `auth.`, `console.`
  and every `<slug>.` host, so a person signed in stays signed in across the move. Staging's `staging.console.`
  cookie is host-only and untouched.
- **CORS:** `services/encore.app` keeps `https://app.academorix.com` for now, so a tab opened before the move
  still reaches the API until it reloads onto `console.`; drop it once old tabs are gone.
- **PWA:** the manifest has `start_url` and `scope` `/` and no `id`, so it follows whichever origin serves it.
  An app installed from `app.` keeps opening `app.` (which redirects); installing again from `console.` replaces
  it. The service worker is per origin: `console.` registers its own on the first visit.
- **Sites preview, desktop sign-in:** `app.` is no longer an origin that may frame a preview or start a desktop
  sign-in (it serves nothing); only `console.` and the caller's own workspace host are.
