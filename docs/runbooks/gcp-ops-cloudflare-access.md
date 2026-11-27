# Cloudflare Access for the ops hosts (GlitchTip, Chatwoot, Twenty)

ACA-2119, ACA-2121, ACA-2122. CTO, 27 Nov: every ops host sits behind a Cloudflare Access **Allow**
application for `@figentra.com` and `@academorix.com`; only GlitchTip's SDK ingest paths and, once the widget
is switched on, Chatwoot's widget paths get a **Bypass** application. This replaces "Chatwoot public for the
widget and the API" (ruling 1).

**Who does it.** Idris creates the policies, the applications and the DNS records himself, through the
Cloudflare API with the bodies below, after the first ops apply. Agents never call Cloudflare. The repository
does not manage Access in code (no `cloudflare_zero_trust_access_application` anywhere), as for the Ops hosts
(`docs/runbooks/ops-access.md`). The identity providers are the ones that page sets up (Zoho, one-time PIN);
the bodies leave `allowed_idps` out, so every login method of the account is offered.

**How Access picks an application.** The application with the most specific matching path wins, so an Allow
application on the whole host and a Bypass application on a few paths of it work together. A path covers its
subpaths; a wildcard in a path does not cover the parent path; query strings are not part of a path
(developers.cloudflare.com, "Application paths", read 27 Nov 2026).

## 1. The applications

| Application name | Type | Domain (production) | Domain (staging) | Paths | Session | Policy | When |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GlitchTip (web UI)` | `self_hosted` | `errors.academorix.com` | `errors-staging.academorix.com` | the whole host | `24h` | Allow: emails ending `@figentra.com`, `@academorix.com` | before the first DSN points at the host |
| `GlitchTip (SDK ingest)` | `self_hosted` | `errors.academorix.com` | `errors-staging.academorix.com` | the seven ingest paths of `gcp-glitchtip.md` §2 | `24h` | Bypass: everyone | with the web UI application |
| `Chatwoot (support)` | `self_hosted` | `support.academorix.com` | `support-staging.academorix.com` | the whole host | `24h` | Allow: emails ending `@figentra.com`, `@academorix.com` | now: before `chatwoot_public_access = true` |
| `Chatwoot (widget)` | `self_hosted` | `support.academorix.com` | `support-staging.academorix.com` | the widget paths of section 4 | `24h` | Bypass: everyone | **later**: only when `support.chat.provider` turns to `chatwoot` (a CTO yes) |
| `Twenty (CRM)` | `self_hosted` | `crm.academorix.com` | `crm-staging.academorix.com` | the whole host | `24h` | Allow: emails ending `@figentra.com`, `@academorix.com` | before `twenty_public_access = true` |

Staging applications carry the same names with `staging` after the product (`GlitchTip staging (web UI)` and
so on), so the two environments never share an application.

## 2. The two policies (made once, shared by every application)

`POST https://api.cloudflare.com/client/v4/accounts/{account_id}/access/policies`, one call per body. Keep each
answer's `result.id`: it is `STAFF_POLICY_ID` and `BYPASS_POLICY_ID` in the application bodies.

`STAFF_POLICY_ID`:

```json
{
  "name": "Academorix staff (Figentra and Academorix email)",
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

### GlitchTip, production

```json
{
  "name": "GlitchTip (web UI)",
  "type": "self_hosted",
  "domain": "errors.academorix.com",
  "destinations": [{ "type": "public", "uri": "errors.academorix.com" }],
  "session_duration": "24h",
  "app_launcher_visible": true,
  "policies": [{ "id": "STAFF_POLICY_ID", "precedence": 1 }]
}
```

```json
{
  "name": "GlitchTip (SDK ingest)",
  "type": "self_hosted",
  "domain": "errors.academorix.com/api/*/store/",
  "destinations": [
    { "type": "public", "uri": "errors.academorix.com/api/*/store/" },
    { "type": "public", "uri": "errors.academorix.com/api/*/envelope/" },
    { "type": "public", "uri": "errors.academorix.com/api/*/security/" },
    { "type": "public", "uri": "errors.academorix.com/api/*/minidump/" },
    { "type": "public", "uri": "errors.academorix.com/api/embed/error-page/" },
    { "type": "public", "uri": "errors.academorix.com/v1/logs" },
    { "type": "public", "uri": "errors.academorix.com/_health/" }
  ],
  "session_duration": "24h",
  "app_launcher_visible": false,
  "policies": [{ "id": "BYPASS_POLICY_ID", "precedence": 1 }]
}
```

### GlitchTip, staging

```json
{
  "name": "GlitchTip staging (web UI)",
  "type": "self_hosted",
  "domain": "errors-staging.academorix.com",
  "destinations": [{ "type": "public", "uri": "errors-staging.academorix.com" }],
  "session_duration": "24h",
  "app_launcher_visible": true,
  "policies": [{ "id": "STAFF_POLICY_ID", "precedence": 1 }]
}
```

```json
{
  "name": "GlitchTip staging (SDK ingest)",
  "type": "self_hosted",
  "domain": "errors-staging.academorix.com/api/*/store/",
  "destinations": [
    { "type": "public", "uri": "errors-staging.academorix.com/api/*/store/" },
    { "type": "public", "uri": "errors-staging.academorix.com/api/*/envelope/" },
    { "type": "public", "uri": "errors-staging.academorix.com/api/*/security/" },
    { "type": "public", "uri": "errors-staging.academorix.com/api/*/minidump/" },
    { "type": "public", "uri": "errors-staging.academorix.com/api/embed/error-page/" },
    { "type": "public", "uri": "errors-staging.academorix.com/v1/logs" },
    { "type": "public", "uri": "errors-staging.academorix.com/_health/" }
  ],
  "session_duration": "24h",
  "app_launcher_visible": false,
  "policies": [{ "id": "BYPASS_POLICY_ID", "precedence": 1 }]
}
```

### Chatwoot, production (Allow now; the widget Bypass only later, section 4)

```json
{
  "name": "Chatwoot (support)",
  "type": "self_hosted",
  "domain": "support.academorix.com",
  "destinations": [{ "type": "public", "uri": "support.academorix.com" }],
  "session_duration": "24h",
  "app_launcher_visible": true,
  "policies": [{ "id": "STAFF_POLICY_ID", "precedence": 1 }]
}
```

### Chatwoot, staging

```json
{
  "name": "Chatwoot staging (support)",
  "type": "self_hosted",
  "domain": "support-staging.academorix.com",
  "destinations": [{ "type": "public", "uri": "support-staging.academorix.com" }],
  "session_duration": "24h",
  "app_launcher_visible": true,
  "policies": [{ "id": "STAFF_POLICY_ID", "precedence": 1 }]
}
```

### Twenty, production

```json
{
  "name": "Twenty (CRM)",
  "type": "self_hosted",
  "domain": "crm.academorix.com",
  "destinations": [{ "type": "public", "uri": "crm.academorix.com" }],
  "session_duration": "24h",
  "app_launcher_visible": true,
  "policies": [{ "id": "STAFF_POLICY_ID", "precedence": 1 }]
}
```

### Twenty, staging

```json
{
  "name": "Twenty staging (CRM)",
  "type": "self_hosted",
  "domain": "crm-staging.academorix.com",
  "destinations": [{ "type": "public", "uri": "crm-staging.academorix.com" }],
  "session_duration": "24h",
  "app_launcher_visible": true,
  "policies": [{ "id": "STAFF_POLICY_ID", "precedence": 1 }]
}
```

## 4. Chatwoot's widget Bypass (later, when the widget is switched on)

**Not now.** `support.chat.provider` is `none` (the default in `services/platform/support/settings.ts`, an
operator-only platform setting; nothing in the repository sets it to `chatwoot`), so no widget is live and the
whole host stays behind `Chatwoot (support)`. When the CTO says yes to the in-app chat
(`docs/runbooks/ops-integrations-uae.md` section 1), Idris adds the application below **before** the setting
changes.

**The paths, read from the pinned source.** `infra/gcp-ops/images.json` pins `docker.io/chatwoot/chatwoot`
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

### Chatwoot widget, production (later)

```json
{
  "name": "Chatwoot (widget)",
  "type": "self_hosted",
  "domain": "support.academorix.com/packs/js/sdk.js",
  "destinations": [
    { "type": "public", "uri": "support.academorix.com/packs/js/sdk.js" },
    { "type": "public", "uri": "support.academorix.com/widget" },
    { "type": "public", "uri": "support.academorix.com/api/v1/widget/*" },
    { "type": "public", "uri": "support.academorix.com/cable" },
    { "type": "public", "uri": "support.academorix.com/vite/assets/*" },
    { "type": "public", "uri": "support.academorix.com/rails/active_storage/*" },
    { "type": "public", "uri": "support.academorix.com/assets/images/chatwoot_bot.png" },
    { "type": "public", "uri": "support.academorix.com/assets/images/typing.gif" },
    { "type": "public", "uri": "support.academorix.com/audio/widget/ding.mp3" },
    { "type": "public", "uri": "support.academorix.com/brand-assets/logo_thumbnail.svg" }
  ],
  "session_duration": "24h",
  "app_launcher_visible": false,
  "policies": [{ "id": "BYPASS_POLICY_ID", "precedence": 1 }]
}
```

### Chatwoot widget, staging (later)

```json
{
  "name": "Chatwoot staging (widget)",
  "type": "self_hosted",
  "domain": "support-staging.academorix.com/packs/js/sdk.js",
  "destinations": [
    { "type": "public", "uri": "support-staging.academorix.com/packs/js/sdk.js" },
    { "type": "public", "uri": "support-staging.academorix.com/widget" },
    { "type": "public", "uri": "support-staging.academorix.com/api/v1/widget/*" },
    { "type": "public", "uri": "support-staging.academorix.com/cable" },
    { "type": "public", "uri": "support-staging.academorix.com/vite/assets/*" },
    { "type": "public", "uri": "support-staging.academorix.com/rails/active_storage/*" },
    { "type": "public", "uri": "support-staging.academorix.com/assets/images/chatwoot_bot.png" },
    { "type": "public", "uri": "support-staging.academorix.com/assets/images/typing.gif" },
    { "type": "public", "uri": "support-staging.academorix.com/audio/widget/ding.mp3" },
    { "type": "public", "uri": "support-staging.academorix.com/brand-assets/logo_thumbnail.svg" }
  ],
  "session_duration": "24h",
  "app_launcher_visible": false,
  "policies": [{ "id": "BYPASS_POLICY_ID", "precedence": 1 }]
}
```

After a Chatwoot upgrade (a new tag and digest in `images.json`) this list is read again from the new tag's
source, in the same pull request.

## 5. DNS records (zone `academorix.com`, all **Proxied**)

Access only sees traffic that passes through Cloudflare, so every record is proxied (orange cloud).

| Name | Environment | Type | Target |
| --- | --- | --- | --- |
| `errors` | production | see below | GlitchTip's service, output `glitchtip_url` of `infra/gcp-ops` |
| `support` | production | see below | Chatwoot's web service, output `chatwoot_url` |
| `crm` | production | see below | Twenty's server, output `twenty_url` |
| `errors-staging` | staging | see below | output `glitchtip_url` (staging state) |
| `support-staging` | staging | see below | output `chatwoot_url` (staging state) |
| `crm-staging` | staging | see below | output `twenty_url` (staging state) |

**What the Terraform produces today: the `*.run.app` address only.** The root's outputs `glitchtip_url`,
`chatwoot_url` and `twenty_url` are each Cloud Run service's generated `https://….run.app` address (`null`
until the app serves). The root makes **no domain mapping and no load balancer** (no
`google_cloud_run_domain_mapping`, URL map or serverless NEG in `infra/gcp-ops` or `infra/gcp-modules`). A
proxied `CNAME support → <chatwoot_url host>` does not serve: Google's front end routes by the `Host` header,
and Cloudflare's Host-header override (Origin Rules) is Enterprise only (developers.cloudflare.com, "Origin
Rules", read 27 Nov 2026). So the record's type and target come from the **domain step**, still open
(`gcp-glitchtip.md` §3 question 9, the CTO's call):

- **Production (`me-central1`)**: Cloud Run domain mappings are not offered in `me-central1` (Cloud Run docs,
  "Mapping custom domains", read 27 Nov 2026), so the domain step is a global external Application Load
  Balancer with a serverless NEG per service; each record is then an **`A` record to the load balancer's
  address** (an output the domain step adds).
- **Staging (`europe-west1`)**: domain mappings are offered there but are Preview ("not recommended for
  production"); with one, each record is exactly what the mapping lists under `resourceRecords`, and
  Cloudflare's **Always Use HTTPS** stays off until its certificate is issued (same docs). The load balancer
  of production works here too.

The domain step also closes the `*.run.app` address (`default_uri_disabled = true`), which otherwise reaches
the services without Access once they are public (`gcp-glitchtip.md` §2). Until it lands, Idris creates the
Access applications (they protect nothing yet, and cost nothing) but no DNS record.

## 6. Checks (anonymous, after the DNS records exist)

- `curl -s -o /dev/null -w '%{http_code}' https://errors.academorix.com/api/0/` → `302` (Access sign-in);
  `https://errors.academorix.com/_health/` → `200`.
- `https://support.academorix.com/app` and `https://support.academorix.com/api/v1/profile` → `302`; while the
  widget Bypass does not exist, `https://support.academorix.com/packs/js/sdk.js` → `302` too. Once it exists:
  `sdk.js` → `200`, `/app` still `302`.
- `https://crm.academorix.com/` → `302`.
- The same on the `-staging` hosts.

## 7. Then the tfvars (each a pull request, applied by CI)

- Chatwoot: `chatwoot_behind_cloudflare_access = true`, `chatwoot_public_access = true` and
  `chatwoot_super_admin_made = true` together, after the super admin step (`gcp-chatwoot.md` §2).
- Twenty: `twenty_behind_cloudflare_access = true` and `twenty_public_access = true` (`gcp-twenty.md` §2).
- GlitchTip: nothing (`public_ingestion = true` already; its UI is behind Access before the first DSN).
