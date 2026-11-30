# Self-hosted ops tools in the UAE: GlitchTip, Twenty

Two tools Academorix runs itself in the UAE, so their data stays in the country and none of them
is an outside processor:

| Tool | Host | What the apps use it for | Code |
| --- | --- | --- | --- |
| GlitchTip | `https://errors.academorix.com` | crash and error reports (Sentry-compatible) | DSNs only: `docs/runbooks/glitchtip-errors.md` |
| Twenty | `https://crm.academorix.com` | demo and DPA requests from the website, as a Person + Opportunity | `services/comms/marketing/crm-twenty.ts`, `apps/web/lib/forms/persist.ts` |

Support is not one of them: the self-hosted support chat was withdrawn before anything was made (owner,
29 Nov 2026; ACA-2838) and support runs on Zoho Desk at `support.figentra.com` (Zoho's own hosting; ADR 0044
addendum).

**Nothing changes until you set the values below.** The CRM flag is off, the landing's `CRM_HANDOFF` is unset, and the DSNs are the ones you have today. Values are
never written in a file, a commit or a chat: Infisical holds them, the sync scripts copy them
(never printed).

**Turn the CRM on only in the AWS environments (`staging-aws`, `prod-aws`), after the cutover.** Until
the API runs in the UAE, every lead would pass through the current (Ireland) API for nothing.

## Every new name

| Name | Kind | Where | Infisical path (envs) | Value |
| --- | --- | --- | --- | --- |
| `TwentyApiKey` | Encore secret | backend (marketing) | `/services/backend` (`dev`, `staging`, `prod`) | Twenty → Settings → **APIs & Webhooks** → Create key |
| `TwentyBaseUrl` | Encore secret holding config (services read no env vars) | backend (marketing) | `/services/backend` (`dev`, `staging`, `prod`) | `https://crm.academorix.com` (https origin, no path) |
| `CRM_HANDOFF` | landing server value | `apps/web` build | `/ci` (`staging`, `prod`) | `on` only after cutover (unset = off) |
| `SENTRY_URL` | build value | mobile (source-map upload) | `/apps/mobile` (`dev`, `staging`, `prod`) | `https://errors.academorix.com/` |
| `marketing.crm.twenty` | platform flag (global only) | operator app → Flags | — | off (default) / on |

Changed values, same names: `EXPO_PUBLIC_SENTRY_DSN` (`/apps/mobile`), `VITE_SENTRY_DSN` and
`NEXT_PUBLIC_SENTRY_DSN` (`/ci` + GitHub Environment secrets), `ACADEMORIX_DESKTOP_SENTRY_DSN` and
`VITE_SENTRY_DSN` (GitHub repository variables, desktop). See `glitchtip-errors.md`.

## 0. Before this PR's next backend deploy (5 minutes)

Encore will not provision an environment while a declared secret has no value there
(`tools/scripts/secrets/sync-to-encore.sh` syncs empty values for that reason). So create the two
backend names now, **empty is fine** (empty = the CRM stays off):

1. https://eu.infisical.com → project **academorix-legacy** → Secrets → environment **Development** →
   folder `/services/backend` → **Add secret** → `TwentyApiKey` (leave the value empty) → repeat for
   `TwentyBaseUrl`. Then the same two in **Staging** and **Production**.
2. From the repository root (values are never printed), every Encore environment:
   - `bash tools/scripts/secrets/sync-to-encore.sh dev local,dev,pr TwentyApiKey TwentyBaseUrl`
   - `bash tools/scripts/secrets/sync-to-encore.sh staging env=staging TwentyApiKey TwentyBaseUrl`
   - `bash tools/scripts/secrets/sync-to-encore.sh staging env=staging-aws TwentyApiKey TwentyBaseUrl`
   - `bash tools/scripts/secrets/sync-to-encore.sh prod prod TwentyApiKey TwentyBaseUrl`
   - `bash tools/scripts/secrets/sync-to-encore.sh prod env=prod-aws TwentyApiKey TwentyBaseUrl`
3. Check (names and formats only): `bash tools/scripts/secrets/check-secrets.sh staging`.

## 1. (withdrawn) Support chat

This section set up a self-hosted support chat. It was withdrawn before anything was made (owner, 29 Nov
2026; ACA-2838): support runs on Zoho Desk, outside this runbook. The number stays so the references to
sections 2 and 3 hold.

## 2. GlitchTip errors

Follow `docs/runbooks/glitchtip-errors.md` (DSN swap per app, `SENTRY_URL` for mobile source maps,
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
   `bash tools/scripts/secrets/sync-to-encore.sh staging env=staging-aws TwentyBaseUrl TwentyApiKey`.
   Check the key works (one read, value never shown):
   `bash tools/scripts/secrets/check-secrets.sh staging --live` → `LIVE TwentyApiKey 200`.
3. The edge proof must be set (it already is if the rate-limit step of the owner checklist is done):
   `EdgeWorkerSharedSecret` in Encore for that environment and the same value as the landing
   Worker's `EDGE_WORKER_SHARED_SECRET` (`tools/scripts/secrets/sync-edge-secret.sh`).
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
