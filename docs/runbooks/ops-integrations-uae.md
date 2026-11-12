# Self-hosted ops tools in the UAE: Chatwoot, GlitchTip, Twenty

Three tools Academorix runs itself in the UAE, so their data stays in the country and none of them
is an outside processor:

| Tool | Host | What the apps use it for | Code |
| --- | --- | --- | --- |
| Chatwoot | `https://support.academorix.com` | support chat for console staff and (with consent) guardians in the app | `services/platform/support/chatwoot.ts`, `apps/console/src/lib/chatwoot.ts`, `apps/mobile/app/help/chat.tsx` |
| GlitchTip | `https://errors.academorix.com` | crash and error reports (Sentry-compatible) | DSNs only: `docs/runbooks/glitchtip-errors.md` |
| Twenty | `https://crm.academorix.com` | website demo / DPA / beta leads as a Person + Opportunity | `services/comms/marketing/crm-twenty.ts`, `apps/web/lib/forms/persist.ts` |

**Nothing changes until you set the values below.** The chat provider is `none`, the CRM flag is
off, and the DSNs are the ones you have today. Values are never written in a file, a commit or a
chat: Infisical holds them, the sync scripts copy them (never printed).

## Every new name

| Name | Kind | Where | Infisical path (envs) | Value |
| --- | --- | --- | --- | --- |
| `ChatwootIdentityValidationToken` | Encore secret | backend (support) | `/services/backend` (`dev`, `staging`, `prod`) | Chatwoot → Settings → Inboxes → the website inbox → Configuration → **Identity validation** → HMAC token |
| `TwentyApiKey` | Encore secret | backend (marketing) | `/services/backend` (`dev`, `staging`, `prod`) | Twenty → Settings → **APIs & Webhooks** → Create key (no expiry, or set a reminder) |
| `TwentyBaseUrl` | Encore secret holding config (services read no env vars) | backend (marketing) | `/services/backend` (`dev`, `staging`, `prod`) | `https://crm.academorix.com` (https origin, no path) |
| `EXPO_PUBLIC_CHATWOOT_BASE_URL` | public build value | mobile | `/apps/mobile` (`dev`, `staging`, `prod`) | `https://support.academorix.com` (optional: empty = the server's setting) |
| `EXPO_PUBLIC_CHATWOOT_WEBSITE_TOKEN` | public build value | mobile | `/apps/mobile` (`dev`, `staging`, `prod`) | the website inbox's token (optional: empty = the server's setting) |
| `SENTRY_URL` | build value | mobile (source-map upload) | `/apps/mobile` (`dev`, `staging`, `prod`) | `https://errors.academorix.com/` |
| `support.chat.provider` | platform setting | console → Settings → Support (Platform Operator, scope Platform) | — | `none` (default) / `chatwoot` / `intercom` |
| `support.chatwoot.baseUrl` | platform setting | same page | — | `https://support.academorix.com` |
| `support.chatwoot.websiteToken` | platform setting | same page | — | the website inbox's token (public, like Intercom's app id) |
| `marketing.crm.twenty` | platform flag (global only) | operator app → Flags | — | off (default) / on |

Changed values, same names: `EXPO_PUBLIC_SENTRY_DSN` (`/apps/mobile`), `VITE_SENTRY_DSN` and
`NEXT_PUBLIC_SENTRY_DSN` (`/ci` + GitHub Environment secrets), `ACADEMORIX_DESKTOP_SENTRY_DSN` and
`VITE_SENTRY_DSN` (GitHub repository variables, desktop). See `glitchtip-errors.md`.

## 0. Before this PR's next backend deploy (5 minutes)

Encore will not provision an environment while a declared secret has no value there
(`tools/scripts/secrets/sync-to-encore.sh` syncs empty values for that reason). So create the three
backend names now, **empty is fine** (empty = that tool stays off):

1. https://eu.infisical.com → project **academorix-legacy** → Secrets → environment **Development** →
   folder `/services/backend` → **Add secret** → `ChatwootIdentityValidationToken` (leave the value
   empty) → repeat for `TwentyApiKey` and `TwentyBaseUrl`. Then the same three in **Staging** and
   **Production**.
2. From the repository root (values are never printed):
   - `bash tools/scripts/secrets/sync-to-encore.sh dev local,dev,pr ChatwootIdentityValidationToken TwentyApiKey TwentyBaseUrl`
   - `bash tools/scripts/secrets/sync-to-encore.sh staging env=staging ChatwootIdentityValidationToken TwentyApiKey TwentyBaseUrl`
   - `bash tools/scripts/secrets/sync-to-encore.sh prod prod ChatwootIdentityValidationToken TwentyApiKey TwentyBaseUrl`
3. Check (names and formats only): `bash tools/scripts/secrets/check-secrets.sh staging`.

## 1. Chatwoot support chat (about 30 minutes)

1. `https://support.academorix.com` → Settings → Inboxes → **Add inbox** → **Website** → name
   "Academorix app", domain `academorix.com` → create.
2. The inbox → Configuration: copy the **website token**. Turn on **Enforce user identity
   validation** and copy the **HMAC token** (Identity validation).
3. Infisical `/services/backend`, staging first: `ChatwootIdentityValidationToken` = the HMAC
   token. Sync: `bash tools/scripts/secrets/sync-to-encore.sh staging env=staging ChatwootIdentityValidationToken`.
   Production later: the same with `prod prod`. Takes effect after the next backend deploy.
4. Console (staging), signed in as a Platform Operator with your second factor → Settings →
   **Support** → scope **Platform**: `Chatwoot address` = `https://support.academorix.com`,
   `Chatwoot website token` = step 2's token, then **Support chat provider** = **Chatwoot**.
5. Each academy turns chat on for its staff: Settings → Support → **Support chat** on (the academy's
   own choice, as before).
6. Mobile (guardians, optional): Infisical `/apps/mobile` → `EXPO_PUBLIC_CHATWOOT_BASE_URL` and
   `EXPO_PUBLIC_CHATWOOT_WEBSITE_TOKEN` (the same inbox: its HMAC token is the one the server signs
   with) → `bash .claude/worktrees/sync-to-eas.sh staging` → **a new store build** is needed (the
   chat uses the native WebView module `@expo/dom-webview`, new in this release; an older build shows
   "update the app"). Then operator app → Flags → `support.chat.mobile` on. A guardian still has to
   give their own consent in the app before the chat opens.
7. Check: in the staging console the Chatwoot bubble appears (not on Medical, Safeguarding,
   Incidents or the Audit log); a message reaches the inbox, and the contact shows as
   "owner · <academy>" with the custom attributes role, academy id and name, plan, locale. No email,
   phone or person's name is sent.

To switch back: provider **None** (nothing loads) or **Intercom** (the old Messenger path, which
still needs `support.intercom.appId` and `IntercomIdentitySecret`).

## 2. GlitchTip errors

Follow `docs/runbooks/glitchtip-errors.md` (DSN swap per app, `SENTRY_URL` for mobile source maps,
sync to EAS / GitHub, check).

## 3. Twenty CRM leads (about 20 minutes)

1. `https://crm.academorix.com` → Settings → **APIs & Webhooks** → **Create API key** → name
   `academorix-staging` → copy it (shown once). A second key `academorix-prod` for production.
2. Infisical `/services/backend` → **Staging**: `TwentyBaseUrl` = `https://crm.academorix.com`,
   `TwentyApiKey` = the staging key. Sync:
   `bash tools/scripts/secrets/sync-to-encore.sh staging env=staging TwentyBaseUrl TwentyApiKey`.
   Check the key works (one read, value never shown):
   `bash tools/scripts/secrets/check-secrets.sh staging --live` → `LIVE TwentyApiKey 200`.
3. After the next backend deploy: operator app → **Flags** → `marketing.crm.twenty` → global
   override **on**, with a reason.
4. Send a demo request on the staging landing. Within 5 minutes (the sync job's period) Twenty
   shows a Person (the work email) and an Opportunity "Demo request: <academy>, <size>, <country>
   [ref xxxxxxxx]" at stage NEW. A second request from the same email reuses the Person.
5. Production: the same with the prod key, `prod prod`, and the flag in the production operator app.

What goes to Twenty: name, work email, phone, academy / organisation, role, size, country, plan.
Never the free-text message, and never an academy's members, athletes or families. A lead waits at
most 30 days in `crm_leads` if Twenty is down; it is deleted the moment Twenty has it.
