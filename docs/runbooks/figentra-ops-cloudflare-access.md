# Cloudflare Access for the Figentra ops hosts (Figentra Errors, Figentra Desk, Figentra CRM)

ACA-2119, ACA-2121, ACA-2122. The ops tools are **Figentra company-wide services** (owner decision 27 Nov) on
`figentra.com`: **Figentra Errors** (GlitchTip) at `errors.figentra.com`, **Figentra Desk** (Chatwoot) at
`desk.figentra.com`, **Figentra CRM** (Twenty) at `crm.figentra.com`. Everything below lives in the
**FIGENTRA Cloudflare account** (zone `figentra.com`), never the Academorix account; `{account_id}` is the
Figentra account's id. Inside them each product has its own space: Academorix has the Desk inbox
"Academorix Support", the CRM workspace "Academorix" and an Errors project per Academorix app and environment.

CTO, 27 Nov: every ops host sits behind a Cloudflare Access **Allow**
application for `@figentra.com` and `@academorix.com`; only GlitchTip's SDK ingest paths and, once the widget
is switched on, Chatwoot's widget paths get a **Bypass** application. This replaces "Chatwoot public for the
widget and the API" (ruling 1).

**Who does it.** The CTO (Idris) creates the policies, the applications and the DNS records himself, in the
Figentra account, through the Cloudflare API with the bodies below, after the first ops apply. Agents never call Cloudflare. The repository
does not manage Access in code (no `cloudflare_zero_trust_access_application` anywhere), as for the Ops hosts
(`docs/runbooks/ops-access.md`). The identity providers are the ones that page sets up (Zoho, one-time PIN);
the bodies leave `allowed_idps` out, so every login method of the account is offered.

**How Access picks an application.** The application with the most specific matching path wins, so an Allow
application on the whole host and a Bypass application on a few paths of it work together. A path covers its
subpaths; a wildcard in a path does not cover the parent path; query strings are not part of a path
(developers.cloudflare.com, "Application paths", read 27 Nov 2026).

## 1. The applications

| Application name | Type | Domain | Paths | Session | Policy | When |
| --- | --- | --- | --- | --- | --- | --- |
| `Figentra Errors (web UI)` | `self_hosted` | `errors.figentra.com` | the whole host | `24h` | Allow: emails ending `@figentra.com`, `@academorix.com` | before the first DSN points at the host |
| `Figentra Errors (SDK ingest)` | `self_hosted` | `errors.figentra.com` | the seven ingest paths of `gcp-glitchtip.md` §2 | `24h` | Bypass: everyone | with the web UI application |
| `Figentra Desk (agents)` | `self_hosted` | `desk.figentra.com` | the whole host | `24h` | Allow: emails ending `@figentra.com`, `@academorix.com` | now: before `chatwoot_public_access = true` |
| `Figentra Desk (widget)` | `self_hosted` | `desk.figentra.com` | the widget paths of section 4 | `24h` | Bypass: everyone | **later**: only when `support.chat.provider` turns to `chatwoot` (a CTO yes) |
| `Figentra CRM` | `self_hosted` | `crm.figentra.com` | the whole host | `24h` | Allow: emails ending `@figentra.com`, `@academorix.com` | before `twenty_public_access = true` |

There are **no staging applications and no staging hosts** (owner decision 27 Nov: the ops tools run in
production only). Staging apps use the production hosts: they send errors to GlitchTip's staging project's DSN,
and the staging support widget, when switched on, uses a separate Chatwoot test inbox on the same instance.

## 2. The two policies (made once, shared by every application)

`POST https://api.cloudflare.com/client/v4/accounts/{account_id}/access/policies`, one call per body. Keep each
answer's `result.id`: it is `STAFF_POLICY_ID` and `BYPASS_POLICY_ID` in the application bodies.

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
ids from section 2 in place of `STAFF_POLICY_ID` / `BYPASS_POLICY_ID`. `destinations` replaces the old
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

### Figentra Desk (Chatwoot): Allow now; the widget Bypass only later, section 4

```json
{
  "name": "Figentra Desk (agents)",
  "type": "self_hosted",
  "domain": "desk.figentra.com",
  "destinations": [{ "type": "public", "uri": "desk.figentra.com" }],
  "session_duration": "24h",
  "app_launcher_visible": true,
  "policies": [{ "id": "STAFF_POLICY_ID", "precedence": 1 }]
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

## 4. Chatwoot's widget Bypass (later, when the widget is switched on)

**Not now.** `support.chat.provider` is `none` (the default in `services/platform/support/settings.ts`, an
operator-only platform setting; nothing in the repository sets it to `chatwoot`), so no widget is live and the
whole host stays behind `Figentra Desk (agents)`. When the CTO says yes to the in-app chat
(`docs/runbooks/ops-integrations-uae.md` section 1), Idris adds the application below **before** the setting
changes.

**The paths, read from the pinned source.** `infra/figentra-ops/images.json` pins `docker.io/chatwoot/chatwoot`
tag `v4.19.1`, digest `sha256:a0d571a3a2f78f4fa4b1d7c21a53309c0184068d6021b3664ab37788faef04c1` (on 27 Nov
`docker buildx imagetools inspect docker.io/chatwoot/chatwoot:v4.19.1` answered that same index digest; image
created 2026-10-24). The source is the `v4.19.1` tag of github.com/chatwoot/chatwoot, commit
`caab07a8f00032d5205b5a5d7e2eb0ba2f3d2d82` (2026-10-24). Every path the website widget loads, and nothing more:

| Path (bypassed) | What the widget does there | Source at v4.19.1 |
| --- | --- | --- |
| `/packs/js/sdk.js` | the loader script a page embeds; our console loads it too (`apps/console/src/lib/chatwoot-policy.ts:29`) | `vite.lib.config.ts:8`, `:51-53` (built to `public/packs/js/sdk.js`); `app/models/channel/web_widget.rb:70` (`BASE_URL+"/packs/js/sdk.js"`) |
| `/widget` | the widget page in the iframe (`?website_token=…`; our mobile app opens it, `apps/mobile/lib/support-chat.ts:145`) | `config/routes.rb:38` (`resource :widget, only: [:show]`); `app/javascript/sdk/IFrameHelper.js:54` |
| `/api/v1/widget/*` | conversations, messages, contact, labels, events, campaigns, inbox members, config, direct uploads | `config/routes.rb:543-574` (`namespace :widget`); `app/javascript/widget/api/endPoints.js:8-104`, `conversation.js:38-76`, `contacts.js:7-24` |
| `/cable` | live messages and typing (Action Cable, subscribed by the contact's pubsub token) | Rails' default Action Cable mount path, not moved (`config/initializers/cors.rb:28-29` commented out); the widget passes no host, `app/javascript/widget/helpers/actionCable.js:20` → `app/javascript/shared/helpers/BaseActionCableConnector.js:15-17` |
| `/vite/assets/*` | the widget's compiled script, styles and fonts | `app/views/widgets/show.html.erb:37` (`vite_javascript_tag 'widget'`); `package.json:28` (`public/vite/assets/widget-*.js`); fonts bundled from `app/javascript/widget/assets/scss/woot.scss:5` |
| `/rails/active_storage/*` | attachments and avatars shown in the widget, and the visitor's upload after `direct_uploads` (local disk service) | `app/models/attachment.rb:57-58`, `:67-71` (`url_for`); `app/models/concerns/avatarable.rb:15-16`; `app/javascript/widget/components/ChatAttachment.vue:86`, `:157`; `config/storage.yml:5-7` (`Disk`; our `ACTIVE_STORAGE_SERVICE=local`) |
| `/assets/images/chatwoot_bot.png` | a bot message's avatar | `app/javascript/widget/components/AgentMessage.vue:89`, `UnreadMessage.vue:63` |
| `/assets/images/typing.gif` | the agent-typing bubble (relative to `/widget`) | `app/javascript/widget/components/AgentTypingBubble.vue:16` |
| `/audio/widget/ding.mp3` | the new-message sound, fetched by the SDK on the host page | `app/javascript/sdk/IFrameHelper.js:142-143`; `app/javascript/shared/helpers/AudioNotificationHelper.js:30` |
| `/brand-assets/logo_thumbnail.svg` | the "Powered by" logo in the widget footer | `app/javascript/shared/components/Branding.vue:68`; `config/installation_config.yml:21-22` (`LOGO_THUMBNAIL`) |

**Stay behind the Allow application** (agents and owners only): `/` and `/app/*` (the dashboard,
`config/routes.rb:17-36`), `/auth/*` (sign-in, `:3`), `/super_admin/*` (`:777-831`, Sidekiq at
`/monitoring/sidekiq` `:828`), `/installation/*` (`:832`), `/api/v1/accounts/*` and `/api/v1/profile`
(`:52`, `:520`), `/api/v2/*` (`:577`), `/platform/api/v1/*` (`:646`), `/public/api/v1/inboxes/*` (the API
channel for custom clients, `:672-689`; the website widget does not use it), `/survey/responses/*` and
`/public/api/v1/csat_survey/*` (e-mailed CSAT links, `:39-41`, `:691`), `/hc/*` (Chatwoot's help-centre
portal, `:696-707`; the widget reads `/hc/<slug>/<locale>/articles.json` only when a portal is linked to the
inbox, `app/javascript/widget/api/endPoints.js:119`, and Academorix keeps its own help centre), `/bot` and
`/webhooks/*` (channel integrations, `:719-730` onwards; none is configured), `/swagger/*` (`:837-838`). Opening any of them later is a CTO
question, not an edit of this list.

**What the Bypass also opens, knowingly.** `/vite/assets/*` holds the dashboard's compiled code beside the
widget's (hashed names, no data: the paths cannot be told apart). `/cable` serves the agents' dashboard too;
every subscription carries a pubsub token (`BaseActionCableConnector.js:18-21`). `/rails/active_storage/*`
answers signed, expiring ids only.

### Figentra Desk widget (later)

```json
{
  "name": "Figentra Desk (widget)",
  "type": "self_hosted",
  "domain": "desk.figentra.com/packs/js/sdk.js",
  "destinations": [
    { "type": "public", "uri": "desk.figentra.com/packs/js/sdk.js" },
    { "type": "public", "uri": "desk.figentra.com/widget" },
    { "type": "public", "uri": "desk.figentra.com/api/v1/widget/*" },
    { "type": "public", "uri": "desk.figentra.com/cable" },
    { "type": "public", "uri": "desk.figentra.com/vite/assets/*" },
    { "type": "public", "uri": "desk.figentra.com/rails/active_storage/*" },
    { "type": "public", "uri": "desk.figentra.com/assets/images/chatwoot_bot.png" },
    { "type": "public", "uri": "desk.figentra.com/assets/images/typing.gif" },
    { "type": "public", "uri": "desk.figentra.com/audio/widget/ding.mp3" },
    { "type": "public", "uri": "desk.figentra.com/brand-assets/logo_thumbnail.svg" }
  ],
  "session_duration": "24h",
  "app_launcher_visible": false,
  "policies": [{ "id": "BYPASS_POLICY_ID", "precedence": 1 }]
}
```

After a Chatwoot upgrade (a new tag and digest in `images.json`) this list is read again from the new tag's
source, in the same pull request.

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
| `desk` | `A` | **Proxied** | output `load_balancer_ip` (Figentra Desk) |
| `crm` | `A` | **Proxied** | output `load_balancer_ip` (Figentra CRM) |
| `_acme-challenge.errors`, `_acme-challenge.desk`, `_acme-challenge.crm` | `CNAME` | DNS only | output `certificate_dns_records` (name, type and data per host) |

- **Certificates.** Each host has a **Google-managed certificate** in Certificate Manager, validated by a DNS
  authorization: the three `CNAME` records above (DNS only; Cloudflare cannot proxy them anyway). They exist
  from the first apply with the load balancer on, so the CTO adds them before any app serves; the certificate
  issues within minutes to hours and renews on its own while the hosts stay proxied (a certificate validated
  through the load balancer could not: Cloudflare answers for the proxied name).
- **The `A` records** exist once the first app serves (`load_balancer_ip` is `null` before: no address, URL
  map, proxy, forwarding rule or Cloud Armor policy is made, or billed, while nothing serves). A host whose app
  does not serve yet is redirected to `https://figentra.com` by the load balancer, never to another app.
- **Cloudflare SSL/TLS mode: Full (strict)** for the three hosts (a Configuration Rule on `errors.`, `desk.` and
  `crm.figentra.com` if the zone default is lower): the load balancer presents its valid Google-managed
  certificate. **Always Use HTTPS** on: the load balancer listens on 443 only.
- **Cloud Armor's list** is `cloudflare_ip_ranges` in `infra/figentra-ops/envs/production.tfvars`, copied by hand
  from <https://www.cloudflare.com/ips/> (`https://www.cloudflare.com/ips-v4` and `/ips-v6`; 15 IPv4 and 7 IPv6
  ranges, read 27 Nov 2026), never fetched at plan time. When Cloudflare announces a change, a pull request
  updates the tfvars and the list in `ci/scripts/figentra-ops-root.test.mjs` together; CI plans it, the
  production approval applies it. A request from anywhere else (including the `*.run.app` address, which
  ingress closes first) never reaches an app.
- **Private setup steps (open, a CTO ruling).** LB-only ingress also closes `gcloud run services proxy`, which
  calls the `*.run.app` address from the owner's machine. Chatwoot's super-admin step and Twenty's setup
  window (`gcp-chatwoot.md` §2, `gcp-twenty.md` §2) used it while the app was private (no `allUsers`
  invoker), and a private app cannot be reached through the load balancer either, since a browser carries no
  Google identity. So before Chatwoot or Twenty first serves, the CTO rules on their private path.
  Recommendation: for that one step, make the app reachable through the load balancer (`*_public_access =
  true` with `*_behind_cloudflare_access = true`) while its Access application allows **the owner's email
  only**, then widen the policy to the staff domains once the step is done. That needs a change to the
  validations that keep a public Chatwoot from serving before its super admin exists, so it is not made here.
  GlitchTip needs no such step.

## 6. Checks (anonymous, after the DNS records exist)

- `curl -s -o /dev/null -w '%{http_code}' https://errors.figentra.com/api/0/` → `302` (Access sign-in);
  `https://errors.figentra.com/_health/` → `200`.
- `https://desk.figentra.com/app` and `https://desk.figentra.com/api/v1/profile` → `302`; while the
  widget Bypass does not exist, `https://desk.figentra.com/packs/js/sdk.js` → `302` too. Once it exists:
  `sdk.js` → `200`, `/app` still `302`.
- `https://crm.figentra.com/` → `302`.
- The `*.run.app` addresses (outputs `glitchtip_url`, `chatwoot_url`, `twenty_url`) answer `404` or `403` from
  Google's front end (ingress closed); a request straight to `load_balancer_ip` with a `Host` header, from
  outside Cloudflare, gets `403` from Cloud Armor.

## 7. Then the tfvars (each a pull request, applied by CI)

- Chatwoot: `chatwoot_behind_cloudflare_access = true`, `chatwoot_public_access = true` and
  `chatwoot_super_admin_made = true` together, after the super admin step (`gcp-chatwoot.md` §2).
- Twenty: `twenty_behind_cloudflare_access = true` and `twenty_public_access = true` (`gcp-twenty.md` §2).
- GlitchTip: nothing (`public_ingestion = true` already; its UI is behind Access before the first DSN).
