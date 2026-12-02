# Cloudflare Access for the Figentra ops hosts (Figentra Errors, Figentra Desk, Figentra CRM)

ACA-2119, ACA-2121, ACA-2122. The ops tools are **Figentra company-wide services** (owner decision 27 Nov) on
`figentra.com`: **Figentra Errors** (GlitchTip) at `errors.figentra.com`, **Figentra Desk** (Chatwoot) at
`desk.figentra.com`, **Figentra CRM** (Twenty) at `crm.figentra.com`. Everything below lives in the
**FIGENTRA Cloudflare account** (zone `figentra.com`), never the Academorix account; `{account_id}` is the
Figentra account's id. Inside them each product has its own space: Academorix has the Desk inbox
"Academorix Support", the CRM workspace "Academorix" and an Errors project per Academorix app and environment.

CTO, 27 Nov: every ops host sits behind a Cloudflare Access **Allow**
application for `@figentra.com` (the Academorix domain was dropped from the policy on 2 Dec, ACA-2957: these are Figentra
tools; the account's login methods are the One-time PIN and the built-in Cloudflare login); only GlitchTip's SDK ingest paths and, once the widget
is switched on, Chatwoot's widget paths get a **Bypass** application. This replaces "Chatwoot public for the
widget and the API" (ruling 1).

CTO, 27 Nov (private setup steps): there is **no second ingress and no `gcloud run services proxy`**. Chatwoot's
super-admin surface (`desk.figentra.com/super_admin`) and Twenty's first-run setup go through the same load
balancer as everything else, behind their **own** Access applications with a stricter policy than the host's:
**named admins only, session 1h, MFA required** (sections 1 to 3). The Figentra account has no identity provider that
reports a second factor yet (see "Identity providers" below), so these two applications **stay off** until one exists.
Twenty's sign-up stays closed once the first workspace exists (`gcp-twenty.md` §2).

**Who does it.** The CTO (Idris) creates the policies, the applications and the DNS records himself, in the
Figentra account, through the Cloudflare API with the bodies below, after the first ops apply. Agents never call Cloudflare. Since
ACA-2952 f5 the same applications and policies are also declared as code (`infra/cloudflare/access`, scope `figentra`,
every application `mode = "off"`; `packages/academorix/cli/__tests__/ci/infra-cloudflare-access.test.mjs` keeps them equal to the bodies below):
until the CTO adopts them there (import, `infra/cloudflare/README.md` "Wave f5"), these bodies stay the way they are
made, as for the Ops hosts (`apps/academorix/docs/src/internal/runbooks/ops-access.md`). That page describes the
Academorix account only (One-time PIN and Cloudflare account login, corrected 30 Nov, ACA-2928); the Figentra account
has the same two login methods (below).
None of the application bodies names `allowed_idps`, so every login method of the account is offered: the One-time PIN
and the built-in Cloudflare login.

> **Identity providers (read by the CTO on 2 Dec 2026, read-only, ACA-2957).** The Figentra Cloudflare account's
> Access identity providers are the **One-time PIN** (`onetimepin`) and the **built-in Cloudflare login**. There is
> **no Zoho identity provider**. This page and `infra/cloudflare/access` (scope `figentra`) match that list:
> `zoho_only = false` on every application, `zoho_idp_id` empty (nothing may be `zoho_only` while it is empty), and the
> staff policy allows the `@figentra.com` email domain through the One-time PIN. Neither provider reports a second
> factor, so an application whose policy requires MFA cannot be signed in to: the two admin applications
> (`Figentra Desk (super admin)`, `Figentra CRM (setup)`) **stay `mode = "off"`** until an MFA-capable provider exists.
> **Off means no Access application and no policy is made, and the module makes no route, DNS record or tunnel**, so no
> hostname is exposed by them being off; a staff application cannot be switched on while an application in its
> `needs` list is off (Desk needs `desk-admin`). Adding a Zoho OIDC provider to the account later is an **owner** step;
> it then goes in with `TF_VAR_zoho_idp_id`, `zoho_only = true` on the two admin applications and `allowed_idps` in their
> bodies, in one pull request that also updates this page. Agents do not read the account.

**How Access picks an application.** The application with the most specific matching path wins, so an Allow
application on the whole host and a Bypass application on a few paths of it work together. A path covers its
subpaths; a wildcard in a path does not cover the parent path; query strings are not part of a path
(developers.cloudflare.com, "Application paths", read 27 Nov 2026).

## 1. The applications

| Application name | Type | Domain | Paths | Session | Policy | When |
| --- | --- | --- | --- | --- | --- | --- |
| `Figentra Errors (web UI)` | `self_hosted` | `errors.figentra.com` | the whole host | `24h` | Allow: emails ending `@figentra.com` | before the first DSN points at the host |
| `Figentra Errors (SDK ingest)` | `self_hosted` | `errors.figentra.com` | the seven ingest paths of `gcp-glitchtip.md` §2 | `24h` | Bypass: everyone | with the web UI application |
| `Figentra Desk (agents)` | `self_hosted` | `desk.figentra.com` | the whole host | `24h` | Allow: emails ending `@figentra.com` | now: before `chatwoot_public_access = true` |
| `Figentra Desk (widget)` | `self_hosted` | `desk.figentra.com` | the widget paths of section 4 | `24h` | Bypass: everyone | **later**: only when `support.chat.provider` turns to `chatwoot` (a CTO yes) |
| `Figentra Desk (super admin)` | `self_hosted` | `desk.figentra.com` | `/super_admin`, `/installation`, `/monitoring/sidekiq` (each covers everything under it) | `1h` | Allow: **named admins only**, MFA required (`ADMIN_POLICY_ID`, section 2) | **stays off** until an MFA-capable identity provider exists; `Figentra Desk (agents)` needs it on |
| `Figentra CRM` | `self_hosted` | `crm.figentra.com` | the whole host | `24h` | Allow: emails ending `@figentra.com` | before `twenty_public_access = true` |
| `Figentra CRM (setup)` | `self_hosted` | `crm.figentra.com` | the setup and sign-up routes of section 3 | `1h` | Allow: **named admins only**, MFA required (`ADMIN_POLICY_ID`) | **stays off** until an MFA-capable identity provider exists; then before `twenty_setup_window = true`, **deleted** when the window closes |

The two path-scoped applications are the most specific match on their paths, so they win over the whole-host
Allow: a staff member who is not a named admin gets Access's block page on `/super_admin`, not Chatwoot's
sign-in. Chatwoot's `/installation` (the onboarding screen that makes the first super admin to whoever opens
it) and Sidekiq's `/monitoring/sidekiq` (a super-admin-only view) are in the same application: they are the
same kind of surface (confirmed by the CTO on 28 Nov: the first ruling named `/super_admin` only, and
`/installation` and `/monitoring/sidekiq` belong in this application too).

There are **no staging applications and no staging hosts** (owner decision 27 Nov: the ops tools run in
production only). Staging apps use the production hosts: they send errors to GlitchTip's staging project's DSN,
and the staging support widget, when switched on, uses a separate Chatwoot test inbox on the same instance.

## 2. The three policies (made once, shared by the applications)

`POST https://api.cloudflare.com/client/v4/accounts/{account_id}/access/policies`, one call per body. Keep each
answer's `result.id`: it is `STAFF_POLICY_ID`, `ADMIN_POLICY_ID` and `BYPASS_POLICY_ID` in the application
bodies.

`STAFF_POLICY_ID`:

```json
{
  "name": "Figentra staff (Figentra email)",
  "decision": "allow",
  "include": [{ "email_domain": { "domain": "figentra.com" } }],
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

**MFA: no provider of the Figentra account reports it, so the admin applications stay off (CTO, 2 Dec, ACA-2957).** The two
admin applications (`Figentra Desk (super admin)` and `Figentra CRM (setup)`, section 3) are meant to be reached by
named admins whose sign-in reports a second factor, and the policy above requires the `mfa` method for that. The
One-time PIN and the built-in Cloudflare login never report one, so with the account as it is nobody could sign in:
there is **no one-time PIN option and no per-policy MFA fallback** for these two applications, and a break-glass route
does not exist here. Until an MFA-capable identity provider is added to the account (an owner step; for example a
Zoho OIDC provider with two-factor sign-in enforced, `apps/academorix/docs/src/internal/runbooks/ops-access.md`), they
stay **off**, and with them Chatwoot's super-admin step and Twenty's setup window. Code refuses to switch either on
without such a provider (`infra/cloudflare/access` `variables.tf` and `access.mjs`).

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

### Figentra Desk super admin (Chatwoot): named admins only; off until an MFA-capable provider exists

Chatwoot's super-admin console (`/super_admin`, routes `config/routes.rb:777-831` at the pinned v4.19.1),
the installation screen that makes the first super admin (`/installation`, `:832`) and Sidekiq
(`/monitoring/sidekiq`, `:828`). A path covers its subpaths, so no wildcard is needed. This application is
created **with** `Figentra Desk (agents)`, before Chatwoot first serves, and is never removed: the super
admin is made through it (`gcp-chatwoot.md` §2) and every later super-admin visit goes through it too. It cannot be
switched on today: see "Identity providers" above and the MFA paragraph of section 2.

```json
{
  "name": "Figentra Desk (super admin)",
  "type": "self_hosted",
  "domain": "desk.figentra.com/super_admin",
  "destinations": [
    { "type": "public", "uri": "desk.figentra.com/super_admin" },
    { "type": "public", "uri": "desk.figentra.com/installation" },
    { "type": "public", "uri": "desk.figentra.com/monitoring/sidekiq" }
  ],
  "session_duration": "1h",
  "app_launcher_visible": false,
  "policies": [{ "id": "ADMIN_POLICY_ID", "precedence": 1 }]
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

### Figentra CRM setup (Twenty): named admins only, only while the setup window is open; off until an MFA-capable provider exists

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
  "session_duration": "1h",
  "app_launcher_visible": false,
  "policies": [{ "id": "ADMIN_POLICY_ID", "precedence": 1 }]
}
```

## 4. Chatwoot's widget Bypass (later, when the widget is switched on)

**Not now.** `support.chat.provider` is `none` (the default in `services/platform/support/src/modules/support_chat/support_chat.settings.ts`, an
operator-only platform setting; nothing in the repository sets it to `chatwoot`), so no widget is live and the
whole host stays behind `Figentra Desk (agents)`. When the CTO says yes to the in-app chat
(`apps/academorix/docs/src/internal/runbooks/ops-integrations-uae.md` section 1), Idris adds the application below **before** the setting
changes.

**The paths, read from the pinned source.** `infra/figentra-ops/images.json` pins `docker.io/chatwoot/chatwoot`
tag `v4.19.1`, digest `sha256:a0d571a3a2f78f4fa4b1d7c21a53309c0184068d6021b3664ab37788faef04c1` (on 27 Nov
`docker buildx imagetools inspect docker.io/chatwoot/chatwoot:v4.19.1` answered that same index digest; image
created 2026-10-24). The source is the `v4.19.1` tag of github.com/chatwoot/chatwoot, commit
`caab07a8f00032d5205b5a5d7e2eb0ba2f3d2d82` (2026-10-24). Every path the website widget loads, and nothing more:

| Path (bypassed) | What the widget does there | Source at v4.19.1 |
| --- | --- | --- |
| `/packs/js/sdk.js` | the loader script a page embeds; our console loads it too (`apps/academorix/console/src/functions/chatwoot-policy.function.ts:29`) | `vite.lib.config.ts:8`, `:51-53` (built to `public/packs/js/sdk.js`); `app/models/channel/web_widget.rb:70` (`BASE_URL+"/packs/js/sdk.js"`) |
| `/widget` | the widget page in the iframe (`?website_token=…`; our mobile app opens it, `apps/academorix/mobile/src/functions/support-chat.function.ts:145`) | `config/routes.rb:38` (`resource :widget, only: [:show]`); `app/javascript/sdk/IFrameHelper.js:54` |
| `/api/v1/widget/*` | conversations, messages, contact, labels, events, campaigns, inbox members, config, direct uploads | `config/routes.rb:543-574` (`namespace :widget`); `app/javascript/widget/api/endPoints.js:8-104`, `conversation.js:38-76`, `contacts.js:7-24` |
| `/cable` | live messages and typing (Action Cable, subscribed by the contact's pubsub token) | Rails' default Action Cable mount path, not moved (`config/initializers/cors.rb:28-29` commented out); the widget passes no host, `app/javascript/widget/helpers/actionCable.js:20` → `app/javascript/shared/helpers/BaseActionCableConnector.js:15-17` |
| `/vite/assets/*` | the widget's compiled script, styles and fonts | `app/views/widgets/show.html.erb:37` (`vite_javascript_tag 'widget'`); `package.json:28` (`public/vite/assets/widget-*.js`); fonts bundled from `app/javascript/widget/assets/scss/woot.scss:5` |
| `/rails/active_storage/*` | attachments and avatars shown in the widget, and the visitor's upload after `direct_uploads` (local disk service) | `app/models/attachment.rb:57-58`, `:67-71` (`url_for`); `app/models/concerns/avatarable.rb:15-16`; `app/javascript/widget/components/ChatAttachment.vue:86`, `:157`; `config/storage.yml:5-7` (`Disk`; our `ACTIVE_STORAGE_SERVICE=local`) |
| `/assets/images/chatwoot_bot.png` | a bot message's avatar | `app/javascript/widget/components/AgentMessage.vue:89`, `UnreadMessage.vue:63` |
| `/assets/images/typing.gif` | the agent-typing bubble (relative to `/widget`) | `app/javascript/widget/components/AgentTypingBubble.vue:16` |
| `/audio/widget/ding.mp3` | the new-message sound, fetched by the SDK on the host page | `app/javascript/sdk/IFrameHelper.js:142-143`; `app/javascript/shared/helpers/AudioNotificationHelper.js:30` |
| `/brand-assets/logo_thumbnail.svg` | the "Powered by" logo in the widget footer | `app/javascript/shared/components/Branding.vue:68`; `config/installation_config.yml:21-22` (`LOGO_THUMBNAIL`) |

**Stay behind an Allow application** (agents and owners only; `/super_admin`, `/installation` and
`/monitoring/sidekiq` are behind the stricter `Figentra Desk (super admin)` application of section 3):
`/` and `/app/*` (the dashboard,
`config/routes.rb:17-36`), `/auth/*` (sign-in, `:3`), `/api/v1/accounts/*` and `/api/v1/profile`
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
  updates the tfvars and the list in `packages/academorix/cli/__tests__/ci/figentra-ops-root.test.mjs` together; CI plans it, the
  production approval applies it. A request from anywhere else (including the `*.run.app` address, which
  ingress closes first) never reaches an app.
- **Private setup steps (CTO ruling, 27 Nov): the same load balancer, behind their own Access applications.**
  LB-only ingress closes `gcloud run services proxy` (it calls the `*.run.app` address, which ingress refuses),
  and no second ingress is made. Chatwoot's super-admin step and Twenty's setup window
  (`gcp-chatwoot.md` §2, `gcp-twenty.md` §2) therefore go through `desk.figentra.com` and `crm.figentra.com`
  like everything else: the app is public to Cloud Run (`*_public_access = true`, which needs
  `*_behind_cloudflare_access = true`) and Cloudflare Access is the only way to it. The first-run paths sit in
  `Figentra Desk (super admin)` and `Figentra CRM (setup)` (section 3), whose policy is the named admins with MFA and a one-hour
  session, stricter than the staff policy of the rest of the host. They stay off until an MFA-capable identity provider
  exists (section 2), and the app does not serve publicly before they and the DNS records exist. GlitchTip needs no such
  step.

## 6. Checks (anonymous, after the DNS records exist)

- `curl -s -o /dev/null -w '%{http_code}' https://errors.figentra.com/api/0/` → `302` (Access sign-in);
  `https://errors.figentra.com/_health/` → `200`.
- `https://desk.figentra.com/app` and `https://desk.figentra.com/api/v1/profile` → `302`; while the
  widget Bypass does not exist, `https://desk.figentra.com/packs/js/sdk.js` → `302` too. Once it exists:
  `sdk.js` → `200`, `/app` still `302`.
- Only once `Figentra Desk (super admin)` is on (an MFA-capable provider exists, section 2):
  `https://desk.figentra.com/super_admin`, `/super_admin/settings`, `/installation/onboarding` and
  `/monitoring/sidekiq` → `302` to the Access sign-in, and a signed-in **staff** member who is not a named
  admin is refused there (Access's block page, not Chatwoot's), while `/app` still opens for them. A named
  admin whose sign-in has no second factor is refused too.
- `https://crm.figentra.com/` → `302`. While `Figentra CRM (setup)` exists (only once an MFA-capable provider exists), `/welcome`, `/create/workspace`
  and `/graphql` → `302` and refuse a non-admin staff member; after it is deleted, `/welcome` is behind the
  staff policy only, and Twenty answers a sign-up attempt with "sign-up disabled" (`gcp-twenty.md` §2).
- The `*.run.app` addresses (outputs `glitchtip_url`, `chatwoot_url`, `twenty_url`) answer `404` or `403` from
  Google's front end (ingress closed); a request straight to `load_balancer_ip` with a `Host` header, from
  outside Cloudflare, gets `403` from Cloud Armor.

## 7. Then the tfvars (each a pull request, applied by CI)

- Chatwoot: `chatwoot_behind_cloudflare_access = true` and `chatwoot_public_access = true` together with
  `serve.chatwoot = true`, once `Figentra Desk (agents)`, `Figentra Desk (super admin)` (blocked today: it is off, section 2) and the DNS records
  exist; the super admin is then made through the super-admin application (`gcp-chatwoot.md` §2).
- Twenty: `twenty_behind_cloudflare_access = true`, `twenty_public_access = true` and `twenty_setup_window =
  true` together with `serve.twenty = true`, once `Figentra CRM`, `Figentra CRM (setup)` and the DNS records
  exist; then `twenty_setup_window = false` after the first workspace, and `Figentra CRM (setup)` deleted
  (`gcp-twenty.md` §2).
- GlitchTip: nothing (`public_ingestion = true` already; its UI is behind Access before the first DSN).
