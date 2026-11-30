# Self-hosted ops tools in the UAE: Chatwoot, GlitchTip, Twenty

Three tools Academorix runs itself in the UAE, so their data stays in the country and none of them
is an outside processor:

| Tool | Host | What the apps use it for | Code |
| --- | --- | --- | --- |
| Chatwoot | `https://support.academorix.com` | support chat for console staff and (with consent) guardians in the app | `services/platform/support/src/modules/support_chat/queries/chatwoot.query.ts`, `apps/academorix/console/src/functions/chatwoot.function.ts`, `apps/academorix/mobile/src/app/help/chat.tsx` |
| GlitchTip | `https://errors.academorix.com` | crash and error reports (Sentry-compatible) | DSNs only: `apps/academorix/docs/src/internal/runbooks/glitchtip-errors.md` |
| Twenty | `https://crm.academorix.com` | demo and DPA requests from the website, as a Person + Opportunity | `services/academorix/marketing/src/modules/website_leads/actions/crm-twenty.action.ts`, `apps/academorix/landing/src/functions/forms/persist.function.ts` |

**Nothing changes until you set the values below.** The chat provider is `none`, the CRM flag is
off, the landing's `CRM_HANDOFF` is unset, and the DSNs are the ones you have today. Values are
never written in a file, a commit or a chat: Infisical holds them, the sync scripts copy them
(never printed).

**Turn Chatwoot and the CRM on only in the AWS environments (`staging-aws`, `prod-aws`), after the
cutover.** Until the API runs in the UAE, the chat identity and every lead would pass through the
current (Ireland) API for nothing.

## Every new name

| Name | Kind | Where | Infisical path (envs) | Value |
| --- | --- | --- | --- | --- |
| `ChatwootIdentityValidationToken` | Encore secret | backend (support) | `/services/backend` (`dev`, `staging`, `prod`) | Chatwoot → Settings → Inboxes → the website inbox → Configuration → **Identity validation** → HMAC token |
| `TwentyApiKey` | Encore secret | backend (marketing) | `/services/backend` (`dev`, `staging`, `prod`) | Twenty → Settings → **APIs & Webhooks** → Create key |
| `TwentyBaseUrl` | Encore secret holding config (services read no env vars) | backend (marketing) | `/services/backend` (`dev`, `staging`, `prod`) | `https://crm.academorix.com` (https origin, no path) |
| `CRM_HANDOFF` | landing server value | `apps/academorix/landing` build | `/ci` (`staging`, `prod`) | `on` only after cutover (unset = off) |
| `EXPO_PUBLIC_CHATWOOT_BASE_URL` | public build value | mobile | `/apps/academorix/mobile` (`dev`, `staging`, `prod`) | `https://support.academorix.com` (optional: empty = the server's setting) |
| `EXPO_PUBLIC_CHATWOOT_WEBSITE_TOKEN` | public build value | mobile | `/apps/academorix/mobile` (`dev`, `staging`, `prod`) | the website inbox's token (optional: empty = the server's setting) |
| `SENTRY_URL` | build value | mobile (source-map upload) | `/apps/academorix/mobile` (`dev`, `staging`, `prod`) | `https://errors.academorix.com/` |
| `support.chat.provider` | platform setting | console → Settings → Support (Platform Operator, scope Platform) | — | `none` (default) / `chatwoot` / `intercom` |
| `support.chatwoot.baseUrl` | platform setting | same page | — | `https://support.academorix.com` |
| `support.chatwoot.websiteToken` | platform setting | same page | — | the website inbox's token (public, like Intercom's app id) |
| `marketing.crm.twenty` | platform flag (global only) | operator app → Flags | — | off (default) / on |

Changed values, same names: `EXPO_PUBLIC_SENTRY_DSN` (`/apps/academorix/mobile`), `VITE_SENTRY_DSN` and
`NEXT_PUBLIC_SENTRY_DSN` (`/ci` + GitHub Environment secrets), `ACADEMORIX_DESKTOP_SENTRY_DSN` and
`VITE_SENTRY_DSN` (GitHub repository variables, desktop). See `glitchtip-errors.md`.

**Pinned Chatwoot address.** The console, the app and the server accept only
`https://support.academorix.com`, or a `support` host under the staging domain `academorix.online`
(for example `https://support.staging.academorix.online`). Any other address is refused, by the
setting and by every client: the console loads a script from it and the app hands it the
member's identity.

## 0. Before this PR's next backend deploy (5 minutes)

Encore will not provision an environment while a declared secret has no value there
(`packages/academorix/cli/src/core/scripts/secrets/sync-to-encore.sh` syncs empty values for that reason). So create the three
backend names now, **empty is fine** (empty = that tool stays off):

1. https://eu.infisical.com → project **academorix-legacy** → Secrets → environment **Development** →
   folder `/services/backend` → **Add secret** → `ChatwootIdentityValidationToken` (leave the value
   empty) → repeat for `TwentyApiKey` and `TwentyBaseUrl`. Then the same three in **Staging** and
   **Production**.
2. From the repository root (values are never printed), every Encore environment:
   - `pnpm academorix secrets sync-to-encore dev local,dev,pr ChatwootIdentityValidationToken TwentyApiKey TwentyBaseUrl`
   - `pnpm academorix secrets sync-to-encore staging env=staging ChatwootIdentityValidationToken TwentyApiKey TwentyBaseUrl`
   - `pnpm academorix secrets sync-to-encore staging env=staging-aws ChatwootIdentityValidationToken TwentyApiKey TwentyBaseUrl`
   - `pnpm academorix secrets sync-to-encore prod prod ChatwootIdentityValidationToken TwentyApiKey TwentyBaseUrl`
   - `pnpm academorix secrets sync-to-encore prod env=prod-aws ChatwootIdentityValidationToken TwentyApiKey TwentyBaseUrl`
3. Check (names and formats only): `pnpm academorix secrets check-secrets staging`.

## 1. Chatwoot support chat (about 40 minutes, after the cutover)

1. `https://support.academorix.com` → Settings → Inboxes → **Add inbox** → **Website** → name
   "Academorix app", domain `academorix.com` → create.
2. The inbox → Settings and Configuration, so Chatwoot asks for nothing the apps do not send:
   - **Pre-chat form: off** (it would ask for a name and email).
   - **Collect email / "Enable email collect box": off**, and no "continuity via email".
   - **Enforce user identity validation: on**. Copy the **HMAC token** (Identity validation) and
     the **website token**.
   - Settings → **Integrations**: leave every external integration off (no Slack, Dialogflow,
     OpenAI / Captain, Google Translate, webhooks to outside services, dashboard apps): each would
     send transcripts out of the UAE.
3. Infisical `/services/backend`, staging: `ChatwootIdentityValidationToken` = the HMAC token.
   Sync to the AWS environment: `pnpm academorix secrets sync-to-encore staging env=staging-aws ChatwootIdentityValidationToken`.
   Production later: `pnpm academorix secrets sync-to-encore prod env=prod-aws ChatwootIdentityValidationToken`.
   Takes effect after the next backend deploy.
4. Console of that AWS environment, signed in as a Platform Operator with your second factor →
   Settings → **Support** → scope **Platform**: `Chatwoot address` = `https://support.academorix.com`,
   `Chatwoot website token` = step 2's token, then **Support chat provider** = **Chatwoot**.
5. Each academy turns chat on for itself: Settings → Support → **Support chat** on (the academy's
   own choice). That one switch covers the academy's staff **and its families**: with it off,
   neither the console nor a guardian's app offers chat, whatever the platform settings say.
6. Mobile (guardians, optional): Infisical `/apps/academorix/mobile` → `EXPO_PUBLIC_CHATWOOT_BASE_URL` and
   `EXPO_PUBLIC_CHATWOOT_WEBSITE_TOKEN` (the same inbox: its HMAC token is the one the server signs
   with) → `bash .claude/worktrees/sync-to-eas.sh staging` → **a new store build** is needed (the
   chat uses the native `react-native-webview`, new in this release; an older build shows "update
   the app"). Then console → Settings → **Support** → scope **Platform** → **Support chat in the mobile app** on
   (the setting `support.chat.mobile`; it is the only switch: the app asks the server and keeps no
   copy of it). So a guardian sees
   chat only when three things hold: their academy's **Support chat** is on (step 5), this
   platform setting is on, and they gave their own consent in the app.
7. Check: in the console the Chatwoot bubble appears only after a moment (it stays hidden until the
   verified identity is set), never on Medical, Safeguarding, Incidents or the Audit log; a message
   reaches the inbox, and the contact shows as "owner · <academy>" with the custom attributes
   role, academy id and name, plan, locale, and no email or phone. Signing out of the console
   forgets the contact in that browser.

To switch back: provider **None** (nothing loads) or **Intercom** (the old Messenger path, which
still needs `support.intercom.appId` and `IntercomIdentitySecret`).

### Rotation (the identity hash never expires)

The `identifier_hash` the server sends is HMAC-SHA256(user id) with the inbox's HMAC token. It has
no expiry: anyone who copied a member's hash could open a chat as that member for as long as the
token is unchanged. Rotate the token when someone with Chatwoot admin access leaves, after any
suspected leak, and once a year:

1. Chatwoot → the inbox → Configuration → Identity validation → **regenerate** the HMAC token, copy it.
2. Infisical `/services/backend` (staging, then prod) → `ChatwootIdentityValidationToken` = the new
   token → sync (`env=staging-aws`, then `env=prod-aws`) → deploy the backend.
3. Between steps 1 and 2's deploy, chats fail identity validation and do not open (no wrong
   identity is ever accepted). Do it at a quiet hour; the console keeps an identity for at most
   10 minutes, then asks again.

## 2. GlitchTip errors

Follow `apps/academorix/docs/src/internal/runbooks/glitchtip-errors.md` (DSN swap per app, `SENTRY_URL` for mobile source maps,
sync to EAS / GitHub, check).

## 3. Twenty CRM leads (about 30 minutes, after the cutover)

What goes to Twenty: **demo and DPA requests only** (never the app beta sign-up or the AI
waitlist), and of each only name, work email, phone, academy / organisation, role, size, country
and plan. Never the free-text message, and never an academy's members, athletes or families. The
API accepts a lead for the CRM only with the landing's edge proof (`EdgeWorkerSharedSecret` =
the landing Worker's `EDGE_WORKER_SHARED_SECRET`). An email that already belongs to a Person in
Twenty never changes that Person: the new request's details go on the new Opportunity's name.

1. `https://crm.academorix.com` → Settings → **APIs & Webhooks** → **Create API key** → name
   `academorix-staging` → copy it (shown once). A second key `academorix-prod` for production.
2. Infisical `/services/backend` → **Staging**: `TwentyBaseUrl` = `https://crm.academorix.com`,
   `TwentyApiKey` = the staging key. Sync:
   `pnpm academorix secrets sync-to-encore staging env=staging-aws TwentyBaseUrl TwentyApiKey`.
   Check the key works (one read, value never shown):
   `pnpm academorix secrets check-secrets staging --live` → `LIVE TwentyApiKey 200`.
3. The edge proof must be set (it already is if the rate-limit step of the owner checklist is done):
   `EdgeWorkerSharedSecret` in Encore for that environment and the same value as the landing
   Worker's `EDGE_WORKER_SHARED_SECRET` (`packages/academorix/cli/src/core/scripts/secrets/sync-edge-secret.sh`).
4. After the next backend deploy: that environment's operator app → **Flags** →
   `marketing.crm.twenty` → global override **on**, with a reason.
5. Landing: Infisical `/ci` → that environment → `CRM_HANDOFF` = `on` → deploy the landing
   (Actions → frontends → Run workflow, target `web`). Without it only the leads whose email
   failed reach the CRM.
6. Send a demo request on the staging landing. Within 5 minutes (the sync job's period) Twenty
   shows a Person (the work email) and an Opportunity "Demo request: <academy>, <size>, <country>
   [ref <full reference>]" at stage NEW. A second request from the same email reuses the Person.
7. Production: the same with the prod key, `prod env=prod-aws`, the production flag and `/ci` prod.

A lead waits at most 30 days in `crm_leads` if Twenty is down; it is deleted the moment Twenty has it.

### Retention and erasure in Twenty

Twenty is Academorix's own record of a sales lead (Academorix is the controller). Keep it only as
long as it serves the sale:

- **24 months.** Once a month, Twenty → **Opportunities** → filter *Created at* older than 24 months
  and stage not **CUSTOMER** → select all → **Delete**; then **People** → filter *Created at* older
  than 24 months with no Opportunity left → **Delete**. Empty Twenty's deleted-records view
  ("Deleted" filter → **Destroy**) so nothing is kept in the bin.
- **Erasure request (DSAR) from a lead.** Within 30 days: Twenty → **People** → search the email →
  open the Person → delete its Opportunities, notes and tasks, then the Person → **Destroy** it in
  the deleted view. Search the operator's inbox for the same address (the lead email). The API
  holds it at most 30 days in `crm_leads` and `website_leads` (purged automatically); reply to the
  person once done and record the request in the privacy log.
- **Access request.** Twenty → the Person → export (or copy) the Person and its Opportunities and
  send them to the person.
