# Staging environment

Operational guide for the Academorix staging environment. **Staging has never been deployed yet**
(Encore Cloud staging, Cloudflare staging Workers and the EAS preview build are all still to do);
this is the order to do it in. The launch sequencing lives in `docs/LAUNCH-PLAN.md` §3, the open
items in `docs/PENDING-TASKS.md`.

## Domains

Decided by the owner on 2026-10-03.

| Surface | Production                           | Staging                                                                                        |
| ------- | ------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Landing | `https://academorix.com` (`www.` redirects to the apex) | `https://staging.academorix.com`                                            |
| Console | `https://console.academorix.com`     | `https://staging.console.academorix.com`                                                       |
| API     | `https://api.academorix.com`         | `https://staging.api.academorix.com` once that custom domain exists in Encore; until then `https://staging-academorix-xt52.encr.app` is the configured value |
| Studio  | `https://academorix.sanity.studio`   | `https://academorix-staging.sanity.studio` (only when `SANITY_DEPLOY_TOKEN` exists)            |

Retired: `staging-app.academorix.com`, `app.academorix.com`, `api-staging.academorix.com`.
Kept on purpose: the workspace hosts `<slug>.academorix.app` (a UI hint in `apps/console/src/lib/workspace-host.ts`,
and a Better Auth trusted origin / CORS entry — `https://academorix.app`, `https://*.academorix.app` in
`services/encore.app` and `packages/identity/src/server/index.ts`), plus `cal.academorix.app` (calendar feed
host, `services/scheduling/feeds.ts`) and `releases.academorix.app` (Tauri updater endpoint). Their future is
the open item "domain ownership: `.app` vs `.com`" in `docs/PENDING-TASKS.md`.

Cloudflare account `Academorix` (`8c6048c0174bc3ae148c88792e7db5a9`, written in each `wrangler.jsonc`):

| Worker                       | Config                                  | Host                                 |
| ---------------------------- | --------------------------------------- | ------------------------------------ |
| `academorix-web`             | `apps/web/wrangler.jsonc`               | `academorix.com`, `www.academorix.com` |
| `academorix-web-staging`     | `apps/web/wrangler.jsonc` `env.staging` | `staging.academorix.com`             |
| `academorix-console`         | `apps/console/wrangler.jsonc`           | `console.academorix.com`             |
| `academorix-console-staging` | `apps/console/wrangler.jsonc` `env.staging` | `staging.console.academorix.com` |

## Pipeline (GitHub Actions, `academorix/academorix`)

| Trigger                       | Workflow             | Does                                                                                                                                        |
| ----------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Pull request                  | `verify.yml`, `preview.yml` | checks; landing + console built with the staging env and uploaded as **preview versions** (`pr-<n>`) of the staging Workers; EAS Update to `preview` |
| Push to `main`                | `verify.yml` then `deploy-staging.yml` (on `Verify` success) | landing → `academorix-web-staging`, console → `academorix-console-staging`, Studio → `academorix-staging` (token present only) |
| Push to `main` / PR touching `services/` or `packages/` | `backend.yml` | `encore test` once in GitHub (PRs: the gate); on `main`, then the Encore staging rollout of that SHA with `skip_tests` (≈10 min instead of ≈35). Manual run can deploy only (`skip-tests`) |
| Manual (`workflow_dispatch`)  | `release.yml`        | production: landing, console, Studio, each behind the `production` environment's required reviewer; optional EAS Build + Submit behind `mobile-production` |
| Manual, in Encore Cloud       | —                    | backend production promotion, until AWS is connected                                                                                         |

Staging build values (public, not secrets): landing `NEXT_PUBLIC_SITE_URL=https://staging.academorix.com`,
`NEXT_PUBLIC_CONSOLE_URL=https://staging.console.academorix.com`, Sanity project `8h1qe8ww` dataset
`production`, `ACADEMORIX_APP_ENV=staging`, `ACADEMORIX_API_URL` = the staging API; console
`VITE_APP_ENV=staging`, `VITE_API_URL` = the staging API. Production uses `https://academorix.com`,
`https://console.academorix.com` and `https://api.academorix.com`.

Backend non-secret config is not set in Encore: Encore Cloud provides no arbitrary process env vars, so
every per-environment value (console and site origins, Footbar client id, redirect URI and tier,
sign-in and calendar client ids, the person-registry gate) lives in code in
`services/lib/env-config.ts`, selected by `appMeta().environment`. Only secrets (`encore secret set`)
are set by a human. Still to provide there: the Google / Microsoft / Apple sign-in and the Google /
Microsoft calendar client ids (empty = provider off), and the production Footbar client id.

## One-time owner setup

1. **Encore GitHub integration:** Encore Cloud, app `academorix-xt52`, connect GitHub repo
   `academorix/academorix`, root directory `services`, with **push-to-deploy OFF** for staging
   (`backend.yml` triggers the rollout). Create an Encore **OAuth client** (Settings → OAuth Clients)
   and put `ENCORE_CLIENT_ID` / `ENCORE_CLIENT_SECRET` into Infisical `/ci` (staging; prod later) —
   without them `backend.yml` tests but skips the deploy with a notice.
2. **Cloudflare API token** from the `Academorix` account (permissions: Workers Scripts edit, Workers
   Routes edit, DNS edit on the `academorix.com` zone) into Infisical `/ci` as `CLOUDFLARE_API_TOKEN`,
   with `CLOUDFLARE_ACCOUNT_ID=8c6048c0174bc3ae148c88792e7db5a9`, in both `staging` and `prod`. The
   `academorix.com` zone must be on that account (custom domains create their DNS records on first deploy).
3. **Infisical machine identity** for GitHub OIDC (trusting `repo:academorix/academorix:*`, read on `/ci`);
   set the repository variables `INFISICAL_IDENTITY_ID` and `INFISICAL_PROJECT_SLUG` (and `TURBO_TEAM`).
   Optional: `SANITY_DEPLOY_TOKEN` in `/ci` to enable Studio deploys.
4. **GitHub Environment `production`** with a required reviewer (and `mobile-production` for EAS). The
   `staging` environment is created automatically; leave it without reviewers.
5. First staging deploy creates the staging Workers; run `deploy-staging` once (`workflow_dispatch`) before
   relying on PR preview versions, which upload to those Workers.
6. Landing Worker secrets (`SANITY_API_READ_TOKEN`, `SANITY_REVALIDATE_SECRET`) per Worker, including
   `academorix-web-staging`: `bash tools/scripts/secrets/sync-to-worker.sh staging staging`.

## Where things run

| Piece   | Staging                                                                          | Production                                    |
| ------- | -------------------------------------------------------------------------------- | --------------------------------------------- |
| Backend | Encore Cloud staging environment, AWS `me-central-1` (see Domains for the URL)   | Encore Cloud prod, `api.academorix.com`       |
| Console | Worker `academorix-console-staging`                                              | Worker `academorix-console`                   |
| Landing | Worker `academorix-web-staging`                                                  | Worker `academorix-web`                       |
| Mobile  | EAS `staging` profile (alias of `preview`) / channel `preview`; API = staging    | EAS `production` profile / channel            |
| CMS     | Sanity project `8h1qe8ww`, dataset `production` (shared)                         | Sanity dataset `production`                   |
| Stripe  | Test mode keys only                                                              | Live keys, only once Connect is approved      |

Config sources: `services/encore.app`, `apps/console/wrangler.jsonc`, `apps/web/wrangler.jsonc`,
`apps/mobile/eas.json`, `.github/workflows/`.

## Secrets

Two kinds, never a third (see the secrets rule): application secrets live in Encore's secret
manager per environment; developer and CI tokens live in the Infisical vault (`/agents`, `/ci`).
A human sets every value; nothing is written into a file, test or chat.

- Names come from the `secret("…")` declarations in `services/`. List them with
  `node tools/scripts/secrets/doctor.mjs` (names only; currently broken, see PENDING-TASKS) and copy values
  from Infisical into Encore with `bash tools/scripts/secrets/sync-to-encore.sh staging <encore-type>`.
- Landing Worker secrets (`SANITY_API_READ_TOKEN`, `SANITY_REVALIDATE_SECRET`):
  `bash tools/scripts/secrets/sync-to-worker.sh staging staging`.
- Mobile build-time values are non-secret `EXPO_PUBLIC_*` env on the EAS profile.

## Deployment sequence

1. **Backend.** Link the app to Encore Cloud once (`cd services && encore app link`), pick AWS
   `me-central-1`, sync the secrets, then push to the branch Encore Cloud builds for staging. Check
   build and rollout in the Encore Cloud dashboard; verify with the health endpoint and a sign-up.
2. **CMS.** Create the `staging` dataset and import content (`apps/studio` import scripts).
3. **Console.** Build with the strict staging env, then deploy the staging Worker:
   `pnpm --filter @academorix/console build:staging` then `wrangler deploy --env staging`
   (run from `apps/console`). The build refuses to run without `VITE_API_URL`. CI does this on every push to `main`.
4. **Landing.** `pnpm --filter @academorix/web build:cf` with the staging env, then `wrangler deploy --env staging` (CI does this on push to `main`).
5. **Mobile.** `eas build --platform android --profile preview` (iOS needs the Apple Developer account).

## Verify

- Backend: health endpoint answers, sign-up creates an academy, `encore test` green on the commit.
- Console and landing load, no console errors, Arabic and RTL toggles work, no fixture calls in the network log.
- Pilot journey from `docs/LAUNCH-PLAN.md` §3 passes end to end (sign-up to pickup and notification).
- Mobile preview build installs and signs in against the staging API.

## Operations

- Logs, traces, metrics, database access and rollouts: Encore Cloud dashboard (and the `encore logs`
  / `encore db shell` CLI for the linked environment).
- Worker logs: `wrangler tail --env staging`; Worker rollback: `wrangler rollback --env staging`.
- Backend rollback: roll the Encore Cloud environment back to the previous rollout from the dashboard.
- Mobile: ship a fix over EAS Update on the `preview` channel, or rebuild the previous commit.
