# Cloudflare Access for the Figentra ops hosts (Figentra Errors, Figentra CRM)

ACA-2121, ACA-2122. The ops tools are **Figentra company-wide services** (owner decision 27 Nov) on
`figentra.com`: **Figentra Errors** (GlitchTip) at `errors.figentra.com` and **Figentra CRM** (Twenty) at
`crm.figentra.com`. Everything below lives in the **FIGENTRA Cloudflare account** (zone `figentra.com`), never
the Academorix account; `{account_id}` is the Figentra account's id. Inside them each product has its own
space: Academorix has the CRM workspace "Academorix" and an Errors project per Academorix app and environment.
Support is not an ops host: the self-hosted desk was withdrawn (owner, 29 Nov 2026; ACA-2838) and support
runs on Zoho Desk at `support.figentra.com` (Zoho's own hosting, ADR 0044 addendum), so nothing here covers it.

CTO, 27 Nov: every ops host sits behind a Cloudflare Access **Allow**
application for `@figentra.com` and `@academorix.com`; only GlitchTip's SDK ingest paths get a **Bypass**
application.

CTO, 27 Nov (private setup steps): there is **no second ingress and no `gcloud run services proxy`**. Twenty's
first-run setup goes through the same load balancer as everything else, behind its **own** Access application with a stricter policy than the host's:
**named admins only, session 1h, signed in through the Zoho identity provider with two-factor sign-in enforced** (sections 1 to 3; the one-time PIN is not offered on that application). Twenty's sign-up stays closed once the first
workspace exists (`gcp-twenty.md` §2).

**Who does it.** The CTO (Idris) creates the policies, the applications and the DNS records himself, in the
Figentra account, through the Cloudflare API with the bodies below, after the first ops apply. Agents never call Cloudflare. The repository
does not manage Access in code (no `cloudflare_zero_trust_access_application` anywhere), as for the Ops hosts
(`docs/runbooks/ops-access.md`). The identity providers are the ones that page sets up (Zoho, one-time PIN).
The staff applications leave `allowed_idps` out, so every login method of the account is offered; the admin
application (`Figentra CRM (setup)`) names the Zoho provider only (`ZOHO_IDP_ID`) and never offers the
one-time PIN (CTO, 28 Nov).

**How Access picks an application.** The application with the most specific matching path wins, so an Allow
application on the whole host and a Bypass application on a few paths of it work together. A path covers its
subpaths; a wildcard in a path does not cover the parent path; query strings are not part of a path
(developers.cloudflare.com, "Application paths", read 27 Nov 2026).

## 1. The applications

| Application name | Type | Domain | Paths | Session | Policy | When |
| --- | --- | --- | --- | --- | --- | --- |
| `Figentra Errors (web UI)` | `self_hosted` | `errors.figentra.com` | the whole host | `24h` | Allow: emails ending `@figentra.com`, `@academorix.com` | before the first DSN points at the host |
| `Figentra Errors (SDK ingest)` | `self_hosted` | `errors.figentra.com` | the seven ingest paths of `gcp-glitchtip.md` §2 | `24h` | Bypass: everyone | with the web UI application |
| `Figentra CRM` | `self_hosted` | `crm.figentra.com` | the whole host | `24h` | Allow: emails ending `@figentra.com`, `@academorix.com` | before `twenty_public_access = true` |
| `Figentra CRM (setup)` | `self_hosted` | `crm.figentra.com` | the setup and sign-up routes of section 3 | `1h` | Allow: **named admins only**, MFA required (`ADMIN_POLICY_ID`, section 2) | before `twenty_setup_window = true`; **deleted** when the window closes |

The path-scoped setup application is the most specific match on its paths, so it wins over the whole-host
Allow: a staff member who is not a named admin gets Access's block page on `/welcome`, not Twenty's sign-up.

There are **no staging applications and no staging hosts** (owner decision 27 Nov: the ops tools run in
production only). Staging apps use the production hosts: they send errors to GlitchTip's staging project's DSN.

## 2. The three policies (made once, shared by the applications)

`POST https://api.cloudflare.com/client/v4/accounts/{account_id}/access/policies`, one call per body. Keep each
answer's `result.id`: it is `STAFF_POLICY_ID`, `ADMIN_POLICY_ID` and `BYPASS_POLICY_ID` in the application
bodies.

`STAFF_POLICY_ID`:

```json
{
  "name": "Figentra staff (Figentra and Academorix email)",
  "decision": "allow",
  "include": [
    { "email_domain": { "domain": "figentra.com" } },
    { "email_domain": { "domain": "academorix.com" } }
  ],
  "session_duration": "24h"
}
```

`ADMIN_POLICY_ID` (stricter than the staff policy: named admins, MFA, one hour). Idris replaces
`ADMIN_EMAIL_1` and `ADMIN_EMAIL_2` with the owner's and his own addresses when he sends the call; the list
is those named people and nobody else, and changing it is a CTO decision:

```json
{
  "name": "Figentra ops admins (named, MFA, 1h)",
  "decision": "allow",
  "include": [
    { "email": { "email": "ADMIN_EMAIL_1" } },
    { "email": { "email": "ADMIN_EMAIL_2" } }
  ],
  "require": [{ "auth_method": { "auth_method": "mfa" } }],
  "session_duration": "1h"
}
```

**MFA: Zoho with two-factor sign-in enforced, no one-time PIN (CTO, 28 Nov).** The admin application
(`Figentra CRM (setup)`, section 3) is reached only through the Zoho identity provider, whose own two-factor
sign-in is enforced for every named admin (`docs/runbooks/ops-access.md`). The application body names it in `allowed_idps` (`ZOHO_IDP_ID`, replaced by
Idris with the provider's id from the Cloudflare account), so the one-time PIN is not offered on it, and the
policy above also requires the `mfa` method, which passes only when the provider reports a second factor (the
`amr` claim of the login). There is **no one-time PIN option and no per-policy MFA fallback** (no Cloudflare
authenticator-app or security-key setting on this policy) for this application: an admin whose Zoho
account has no two-factor sign-in is refused, and a break-glass route does not exist here. Idris checks this
with a named admin before the first serve (section 6).

`BYPASS_POLICY_ID`:

```json
{
  "name": "Public paths (bypass)",
  "decision": "bypass",
  "include": [{ "everyone": {} }]
}
```

## 3. The applications, as sent

`POST https://api.cloudflare.com/client/v4/accounts/{account_id}/access/apps`, one call per body, with the two
ids from section 2 in place of `STAFF_POLICY_ID`, `ADMIN_POLICY_ID` and `BYPASS_POLICY_ID`. `destinations` replaces the old
`self_hosted_domains`; `domain` repeats the first destination.

### Figentra Errors (GlitchTip)

```json
{
  "name": "Figentra Errors (web UI)",
  "type": "self_hosted",
  "domain": "errors.figentra.com",
  "destinations": [{ "type": "public", "uri": "errors.figentra.com" }],
  "session_duration": "24h",
  "app_launcher_visible": true,
  "policies": [{ "id": "STAFF_POLICY_ID", "precedence": 1 }]
}
```

```json
{
  "name": "Figentra Errors (SDK ingest)",
  "type": "self_hosted",
  "domain": "errors.figentra.com/api/*/store/",
  "destinations": [
    { "type": "public", "uri": "errors.figentra.com/api/*/store/" },
    { "type": "public", "uri": "errors.figentra.com/api/*/envelope/" },
    { "type": "public", "uri": "errors.figentra.com/api/*/security/" },
    { "type": "public", "uri": "errors.figentra.com/api/*/minidump/" },
    { "type": "public", "uri": "errors.figentra.com/api/embed/error-page/" },
    { "type": "public", "uri": "errors.figentra.com/v1/logs" },
    { "type": "public", "uri": "errors.figentra.com/_health/" }
  ],
  "session_duration": "24h",
  "app_launcher_visible": false,
  "policies": [{ "id": "BYPASS_POLICY_ID", "precedence": 1 }]
}
```

### Figentra CRM (Twenty)

```json
{
  "name": "Figentra CRM",
  "type": "self_hosted",
  "domain": "crm.figentra.com",
  "destinations": [{ "type": "public", "uri": "crm.figentra.com" }],
  "session_duration": "24h",
  "app_launcher_visible": true,
  "policies": [{ "id": "STAFF_POLICY_ID", "precedence": 1 }]
}
```

### Figentra CRM setup (Twenty): named admins only, only while the setup window is open

Twenty's first-run routes: the sign-in / sign-up page (`/welcome`), the workspace and profile steps
(`/create/workspace`, `/create/profile`; `/create` covers both), the invite step (`/invite-team`), and the
GraphQL endpoint the sign-up mutation is sent to (`/graphql`).

**Verify against the deployed Twenty version at build.** These routes are named here from Twenty's front-end
route names and its GraphQL sign-up call, and are kept as listed (CTO, 28 Nov). They are not read from the
pinned source: Idris checks them against the deployed Twenty version (`v2.57.1` at the time of writing) at
build, **before** `twenty_setup_window = true` (open the app on a throwaway window in a browser's network
panel, or read `AppPath` in the `twenty-front` source at the deployed tag), and corrects this list in the same
pull request if a route differs. Because `/graphql`
also carries signed-in traffic, this application makes the whole CRM admin-only while it exists: nobody else
has an account then, so nothing is lost, and the application is **deleted** as soon as the window closes
(`gcp-twenty.md` §2, step 5).

```json
{
  "name": "Figentra CRM (setup)",
  "type": "self_hosted",
  "domain": "crm.figentra.com/welcome",
  "destinations": [
    { "type": "public", "uri": "crm.figentra.com/welcome" },
    { "type": "public", "uri": "crm.figentra.com/create" },
    { "type": "public", "uri": "crm.figentra.com/invite-team" },
    { "type": "public", "uri": "crm.figentra.com/graphql" }
  ],
  "allowed_idps": ["ZOHO_IDP_ID"],
  "session_duration": "1h",
  "app_launcher_visible": false,
  "policies": [{ "id": "ADMIN_POLICY_ID", "precedence": 1 }]
}
```

## 4. No support-desk applications

This section held the self-hosted support desk's widget Bypass. The desk was withdrawn before anything was
made (owner, 29 Nov 2026; ACA-2838: no Access application, policy, DNS record or certificate for it ever
existed in the Figentra account), so there is nothing to create here. The number stays so the references to
sections 5 to 7 hold.

## 5. DNS records (FIGENTRA account, zone `figentra.com`, all **Proxied**)

**The load-balancer path (CTO, 27 Nov).** Every request comes in through Cloudflare (proxied DNS and Access) to
a global external HTTPS load balancer (`infra/figentra-ops/lb.tf`), whose Cloud Armor policy admits
**Cloudflare's published ranges only**; a serverless NEG per app hands the request to Cloud Run, whose ingress is
`INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER`, so the `*.run.app` addresses are **closed** to the internet. Variable
validation refuses any serving or public app without that whole path (LB-only ingress, the load balancer on, a
non-empty Cloudflare list), and `terraform_data.lb_guard` repeats the check against the plan's own resources.

| Name | Type | Proxy | Target |
| --- | --- | --- | --- |
| `errors` | `A` | **Proxied** | the root's output `load_balancer_ip` (Figentra Errors) |
| `crm` | `A` | **Proxied** | output `load_balancer_ip` (Figentra CRM) |
| `_acme-challenge.errors`, `_acme-challenge.crm` | `CNAME` | DNS only | output `certificate_dns_records` (name, type and data per host) |

- **Certificates.** Each host has a **Google-managed certificate** in Certificate Manager, validated by a DNS
  authorization: the two `CNAME` records above (DNS only; Cloudflare cannot proxy them anyway). They exist
  from the first apply with the load balancer on, so the CTO adds them before any app serves; the certificate
  issues within minutes to hours and renews on its own while the hosts stay proxied (a certificate validated
  through the load balancer could not: Cloudflare answers for the proxied name).
- **The `A` records** exist once the first app serves (`load_balancer_ip` is `null` before: no address, URL
  map, proxy, forwarding rule or Cloud Armor policy is made, or billed, while nothing serves). A host whose app
  does not serve yet is redirected to `https://figentra.com` by the load balancer, never to another app.
- **Cloudflare SSL/TLS mode: Full (strict)** for the two hosts (a Configuration Rule on `errors.` and
  `crm.figentra.com` if the zone default is lower): the load balancer presents its valid Google-managed
  certificate. **Always Use HTTPS** on: the load balancer listens on 443 only.
- **Cloud Armor's list** is `cloudflare_ip_ranges` in `infra/figentra-ops/envs/production.tfvars`, copied by hand
  from <https://www.cloudflare.com/ips/> (`https://www.cloudflare.com/ips-v4` and `/ips-v6`; 15 IPv4 and 7 IPv6
  ranges, read 27 Nov 2026), never fetched at plan time. When Cloudflare announces a change, a pull request
  updates the tfvars and the list in `ci/scripts/figentra-ops-root.test.mjs` together; CI plans it, the
  production approval applies it. A request from anywhere else (including the `*.run.app` address, which
  ingress closes first) never reaches an app.
- **Private setup steps (CTO ruling, 27 Nov): the same load balancer, behind their own Access applications.**
  LB-only ingress closes `gcloud run services proxy` (it calls the `*.run.app` address, which ingress refuses),
  and no second ingress is made. Twenty's setup window (`gcp-twenty.md` §2) therefore goes through
  `crm.figentra.com` like everything else: the app is public to Cloud Run (`twenty_public_access = true`, which
  needs `twenty_behind_cloudflare_access = true`) and Cloudflare Access is the only way to it. The first-run
  paths sit in `Figentra CRM (setup)` (section 3), whose policy is the named admins signed in through Zoho with
  two-factor enforced (no one-time PIN) and a one-hour session, stricter than the staff policy of the rest of
  the host. The application and the DNS records exist **before** the app first serves. GlitchTip needs no such
  step.

## 6. Checks (anonymous, after the DNS records exist)

- `curl -s -o /dev/null -w '%{http_code}' https://errors.figentra.com/api/0/` → `302` (Access sign-in);
  `https://errors.figentra.com/_health/` → `200`.
- `https://crm.figentra.com/` → `302`. While `Figentra CRM (setup)` exists, `/welcome`, `/create/workspace`
  and `/graphql` → `302` to the Access sign-in and refuse a signed-in **staff** member who is not a named admin
  (Access's block page, not Twenty's); a named admin whose Zoho sign-in has no second factor is refused too,
  and the one-time PIN is not offered on these pages at all; after it is deleted, `/welcome` is behind the
  staff policy only, and Twenty answers a sign-up attempt with "sign-up disabled" (`gcp-twenty.md` §2).
- The `*.run.app` addresses (outputs `glitchtip_url`, `twenty_url`) answer `404` or `403` from
  Google's front end (ingress closed); a request straight to `load_balancer_ip` with a `Host` header, from
  outside Cloudflare, gets `403` from Cloud Armor.

## 7. Then the tfvars (each a pull request, applied by CI)

- Twenty: `twenty_behind_cloudflare_access = true`, `twenty_public_access = true` and `twenty_setup_window =
  true` together with `serve.twenty = true`, once `Figentra CRM`, `Figentra CRM (setup)` and the DNS records
  exist; then `twenty_setup_window = false` after the first workspace, and `Figentra CRM (setup)` deleted
  (`gcp-twenty.md` §2).
- GlitchTip: nothing (`public_ingestion = true` already; its UI is behind Access before the first DSN).
