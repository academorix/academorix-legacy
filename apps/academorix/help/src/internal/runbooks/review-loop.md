# The owner's review loop: previews, dev, staging, production

How the owner sees work quickly while agents keep building, and where to leave feedback. Owner
direction 2026-11-13. The code: `.github/workflows/previews.yml`, `frontends.yml`, `backend.yml`,
`packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh`, `packages/academorix/cli/src/core/scripts/deploy/seed-env.sh`, `services/platform/service-kit/env-config.ts`
(host sets) and each app's `wrangler.jsonc`.

## 1. Which URL shows what

| Environment | Shows | Backend (Encore) | Console | Website | Ops console | Data |
| --- | --- | --- | --- | --- | --- | --- |
| **PR preview** | ONE change (that pull request) | `pr<N>`, `https://pr<N>-academorix-xt52.encr.app` | `https://pr-<N>-academorix-console-preview.academorix.workers.dev` | `https://pr-<N>-academorix-web-preview.academorix.workers.dev` (only when the PR changes the landing) | none | demo world, loads itself at start; every provider is a fake |
| **dev** | everything merged into the launch batch (`integrate/launch`) | a separate Encore Cloud env named `dev` (`https://dev-academorix-xt52.encr.app`, no custom domain) | `https://academorix-console-dev.academorix.workers.dev` | `https://academorix-web-dev.academorix.workers.dev` | none: Ops is reachable only behind Cloudflare Access (ACA-2140, `apps/academorix/help/src/internal/runbooks/ops-access.md`) (help centre: `https://academorix-docs-dev.academorix.workers.dev`) | demo world, re-seeded after every deploy |
| **staging** (today) | the release candidate (`main`) | Encore Cloud `staging`, `https://staging.api.academorix.com` | `https://staging.console.academorix.com` | `https://staging.academorix.com` | `https://staging.ops.academorix.com` (help: `https://staging.help.academorix.com`) | demo / test data. **Unchanged by this work** |
| **staging** (after the cutover, §4.7) | the release candidate (`main`) | `staging-aws` (UAE), `https://api.academorix.online` | `https://app.academorix.online` (sign-in `auth.`, academies `<slug>.academorix.online`) | `https://academorix.online` (`www.` redirects) | `https://ops.academorix.online` (help centre: `https://help.academorix.online`) | test data (seed by hand: `pnpm academorix deploy seed-env staging-aws`) |
| **production** | live | `prod`, `https://api.academorix.com` | `https://console.academorix.com` | `https://academorix.com` | `https://ops.academorix.com` | real academies |

Mobile:

- **PR preview:** when a PR changes `apps/academorix/mobile` JavaScript, an EAS Update goes to the branch `pr-<N>`,
  built for that PR's API. The PR comment links its page on expo.dev (QR code). Open it in an installed
  **development build** (EAS profile `development-device`): scan the QR, or open the
  `exp+academorix://expo-development-client/?url=…` link from the comment. A PR that changes native
  config or dependencies (`app.json`, `app.config.ts`, `eas.json`, `package.json`, `modules/`) says
  **needs a new build** instead.
- **Staging:** the EAS `preview` / `staging` builds talk to the staging API (`https://staging.api.academorix.com` today; `https://api.academorix.online` after the cutover, §4.6). In `apps/academorix/mobile/eas.json` `preview` is an internal build on channel `preview`; `staging` is its own profile (store distribution, channel `staging`, environment `preview`).
- **Production:** EAS profile `production`, channel `production` (`release.yml`, EAS Build + Submit, owner approval).
- **TestFlight / Play internal** stay release candidates from `main` only (`release.yml`).

Also per environment (carried over from the former staging guide, `apps/academorix/help/src/internal/runbooks/staging.md`):

- **Cloudflare Workers.** The Worker names, routes and `env.*` blocks (`staging`, `staging-aws`, `dev`, `preview`) are in each app's `wrangler.jsonc` (`apps/academorix/landing`, `apps/academorix/console`, `apps/sites/renderer`, `apps/academorix/ops`, `apps/academorix/help`, `apps/oversight/console`); they are the one list, so none is copied here. All sit in the Cloudflare account `Academorix`, whose id each `wrangler.jsonc` carries.
- **CMS.** One Sanity project, `8h1qe8ww`, dataset `production`, shared by staging and production (`packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh` writes it into every landing build). The Studio is `https://academorix.sanity.studio` (`apps/academorix/cms/sanity.cli.ts`). The older guide also named `https://academorix-staging.sanity.studio`, deployed only when `SANITY_DEPLOY_TOKEN` exists in Infisical `/ci`; nothing in the repository or a workflow names that host or deploys it, so confirm it before relying on it.
- **Stripe.** Test-mode keys on every non-production environment; live keys only once Connect is approved (owner policy, `cbc6fc6270:docs/history/REMAINING-TASKS.md` 1.13 and 2.2).
- **Backend configuration is in code, not in Encore.** Encore Cloud sets no arbitrary process env vars, so every per-environment, non-secret value (console and site origins, cookie domain, sign-in and calendar client ids, Footbar client id) lives in `services/platform/service-kit/env-config.ts`, selected by `appMeta().environment`; only secrets go through `encore secret set` (a human sets them, `apps/academorix/help/src/internal/runbooks/staging.md` "Secrets"). Still to provide there: the Google, Microsoft and Apple sign-in client ids, the Google and Microsoft calendar client ids (empty = provider off) and the production Footbar client id. Every UAE environment, `staging` included, is the UAE cell (`regionFor` in the same file; ADR 0046).
- **Hosts that are not environment hosts.** Academy workspaces are `<slug>.academorix.com` (ADR 0014, `apps/academorix/help/src/internal/runbooks/domains.md` §1; staging has none and uses `?workspace=<slug>`). The production landing's `www.academorix.com` is attached to the same Worker and redirects to the apex (`apps/academorix/landing/wrangler.jsonc`, `apps/academorix/landing/next.config.mjs`). `*.academorix.app` is kept only as a trusted origin and a CORS entry (`services/encore.app`, `packages/figentra/identity/src/core/server/index.ts`) while old links point there; `cal.academorix.app` serves calendar feeds (`FEED_BASE_URL` in `services/academorix/operations/scheduling/src/modules/scheduling/actions/feeds.action.ts`); `releases.academorix.app` is the desktop updater endpoint (`apps/academorix/console/README.md`). Whether to retire `.app` is the open item `cbc6fc6270:docs/history/REMAINING-TASKS.md` 3.14.
- **Retired hosts.** `staging-app.academorix.com` and `api-staging.academorix.com` (owner decision 2026-10-03). `app.academorix.com` is not retired: it is the production console (`services/platform/service-kit/env-config.ts`, `apps/academorix/console/wrangler.jsonc`), and `console.academorix.com` only redirects to it.

Demo sign-in on every non-production environment: the accounts in `apps/academorix/help/src/internal/standards/demo-accounts.md` (owner
`reem@elite.academy`, coach + parent `omar@elite.academy`, …). The password is `DemoAccountPassword` in
Infisical (`/services/backend` of that environment's values); it is never written in a PR, a comment
or a file.

## 2. How the owner gives feedback

1. **On one change:** open the PR's **Review links** comment (one per PR, updated on every push), try
   the change, then **comment on the PR**. Agents working on that branch pick PR comments up and answer
   in the thread. Point at the screen: the URL path, what you expected, what happened, a screenshot.
2. **On the launch batch as a whole:** use the **dev** links. Leave the comment on the PR that brought
   the change in (its number is in `git log` / the PR list), or open a GitHub issue titled
   `dev: <what>` when it is not clear which change caused it.
3. **On the release candidate:** test **staging**; feedback as an issue
   titled `staging: <what>`. A fix lands through a PR, then `main`, then staging again.
4. **Production** is changed only after approval: each production deploy waits for the owner's approval
   in the GitHub Environment `production`.

## 3. How each environment is updated

```
PR opened / pushed ─▶ Encore preview pr<N> (Encore's GitHub integration)
                    └▶ previews.yml: console (+ website, + EAS Update) ─▶ ONE PR comment
PR merged into integrate/launch ─▶ CI ("encore tests" + ci.yml "verify") green
                    ├▶ backend.yml: roll out to dev (vars.DEV_ENCORE_ENV; unset = skipped) ─▶ queue the demo seed
                    └▶ frontends.yml: academorix-<app>-dev on workers.dev
integrate/launch ─PR─▶ main ─▶ backend.yml: Encore `staging` (or `staging-aws` once STAGING_ENCORE_ENV says so)
                             └▶ frontends.yml: academorix-<app>-staging (or -staging-aws on academorix.online)
main ─▶ production: workflow_dispatch env=prod, approved by the owner (unchanged)
```

- Dev and previews live on workers.dev, a different site from their encr.app API. The console and the
  ops console therefore serve the API on their own origin (`apps/academorix/console/src/worker/same-origin-api.ts`,
  `apps/academorix/ops/src/worker/index.ts`), so the session cookie is first-party and host-only. Better Auth
  trusts exactly that environment's console (env-config `trustedOrigins`), never `*.workers.dev`.
- **Safe by default.** The Encore environment named `staging` and its Workers keep exactly today's
  hosts, cookie, passkey RP id, mail links and CORS entries (pinned by tests in
  `services/platform/service-kit/__tests__/env-config.test.ts` and `services/platform/identity/accounts/src/__tests__/trusted-origins.test.ts`). Dev
  deploys only to the environment named in `DEV_ENCORE_ENV` and refuses `staging`; with the variable
  unset the dev jobs skip with a notice. `main` moves to `staging-aws` only when the owner sets
  `STAGING_ENCORE_ENV=staging-aws`.
- **Who runs what code with which token.** `previews.yml` runs a same-repository pull request's own
  code (build scripts included) with the `preview` environment's Cloudflare, Expo and licence
  tokens. Keep those tokens least-privilege: a Cloudflare token limited to Workers Scripts / KV / D1
  on this account (no DNS, no zone settings, no other zones), an Expo robot token with update
  rights only, and never a production secret in `preview` or `dev`. Forks and Dependabot never run it.
- staging-aws (`academorix.online`) is the production host map on its own registrable domain: the session
  cookie is `Domain=academorix.online` and never reaches `academorix.com`.
- Nothing new in CI creates DNS: the staging-aws Workers use **zone routes**, dev and previews use
  workers.dev only. DNS records are made by the owner by hand (§4.1).
- The dev seed is queued after each dev rollout (`seed-env.sh dev --no-wait`, idempotent, one run at a
  time). A preview seeds itself at start (`services/platform/identity/tenancy/src/modules/tenancy/actions/preview-seed.action.ts`).
- Preview cleanup when a PR closes: the comment says the links are retired, and the EAS branch
  `pr-<N>` is deleted. Encore deletes the `pr<N>` environment itself; Cloudflare keeps only the newest
  1000 version aliases per Worker, so old `pr-<N>` aliases age out on their own.

## 4. Owner setup (one time)

Everything below is a human step; agents never change DNS, secrets or Encore / Cloudflare settings.

### 4.1 DNS records for `academorix.online` (Cloudflare zone `965410cd2a1c61d2c14382a12d99e737`, empty today)

| Type | Name | Content | Proxy status | Serves |
| --- | --- | --- | --- | --- |
| `AAAA` | `@` (`academorix.online`) | `100::` | Proxied | website (academorix-web-staging-aws, route `academorix.online/*`) |
| `AAAA` | `www` | `100::` | Proxied | website, redirects to the apex (route `www.academorix.online/*`) |
| `AAAA` | `app` | `100::` | Proxied | console (academorix-console-staging-aws) |
| `AAAA` | `auth` | `100::` | Proxied | console sign-in screens |
| `AAAA` | `console` | `100::` | Proxied | console (301 to `app.`) |
| `AAAA` | `ops` | `100::` | Proxied | ops console (academorix-operator-staging-aws, route `ops.academorix.online/*`) |
| `AAAA` | `*` | `100::` | Proxied | academy hosts `<slug>.academorix.online` (console route `*.academorix.online/*`) |
| `CNAME` | `api` | the target Encore shows when you add the custom domain (§4.2) | **DNS only** (grey) | staging API (staging-aws). Must stay grey: a proxied `api` would be caught by the console's wildcard route |
| `AAAA` | `*.sites` | `100::` | Proxied | academy websites `<slug>.sites.academorix.online` (academorix-sites-staging-aws). Needs a certificate for `*.sites.academorix.online`: Universal SSL covers one level only, so order an Advanced Certificate (SSL/TLS → Edge Certificates → Order Advanced Certificate, hosts `*.sites.academorix.online`) or skip this row until staging needs academy websites |
| `AAAA` | `help` | `100::` | Proxied | help centre (academorix-docs-staging-aws, route `help.academorix.online/*`) |

Recommended, so nobody can send mail as the domain (it sends none): `TXT @ "v=spf1 -all"` and
`TXT _dmarc "v=DMARC1; p=reject"`.

The free Universal SSL certificate is already active for `academorix.online` and `*.academorix.online`.
SSL/TLS mode: **Full (strict)**.

### 4.2 Encore

1. **Dev: create a new Encore Cloud environment named `dev`** (type Development; Encore → app
   `academorix-xt52` → Environments → Create). Settings → Git: **push-to-deploy off** (backend.yml
   rolls it out). Sync its secrets: `pnpm academorix secrets sync-to-encore dev env=dev`
   (leave provider secrets empty there: demo data only). Its URL is
   `https://dev-academorix-xt52.encr.app`. Then set the repository variable `DEV_ENCORE_ENV=dev`
   (§4.4). The existing environment `staging` is not touched.
2. **staging-aws** (for the cutover, §4.7): first get `https://staging-aws-academorix-xt52.encr.app/health`
   to answer 200 (it answered 500 on 2026-11-13). Then Settings → Custom Domains → add
   `api.academorix.online`; create the `api` CNAME of §4.1 with the target Encore shows (DNS only).
   `curl https://api.academorix.online/health` must answer 200.
3. **Per-PR preview environments.** Encore → app → Settings → GitHub: connect
   `academorix/academorix-legacy` if it is not, and turn on **Preview Environments** for pull requests.
   Each PR then gets the environment `pr<N>` at `https://pr<N>-academorix-xt52.encr.app` (previews.yml
   derives the URL from the PR number), deleted when the PR closes. Preview secrets are the Encore
   "preview" type: `pnpm academorix secrets sync-to-encore dev pr` (at least `BetterAuthSecret`,
   `DemoAccountPassword`, `SeedKey`; providers stay fake there whatever their values).

### 4.3 Cloudflare API token (`CLOUDFLARE_API_TOKEN`, Infisical `/ci`)

Add to the token the deploys use (dev, preview and staging values): **Zone → Workers Routes → Edit**
and **Zone → Zone → Read** on `academorix.online` (the `staging` values only: staging-aws deploys); account **Workers Scripts → Edit**, **Workers KV
Storage → Edit**, **D1 → Edit** (the landing's page cache on dev and previews is created on first
deploy by `packages/academorix/cli/src/core/scripts/deploy/cf-cache-bindings.script.mjs`). Optional: Workers & Pages → `academorix-*-preview`
and `academorix-*-dev` → Settings → Domains & Routes → enable **Cloudflare Access** on workers.dev and
preview URLs, so only the team can open them.

Optional, for per-visitor rate limits on dev and previews (owner): give `academorix-console-dev` and
`academorix-console-preview` the Worker secret `EDGE_WORKER_SHARED_SECRET` (Workers & Pages → the
Worker → Settings → Variables and Secrets), value = the Encore `EdgeWorkerSharedSecret` of the dev
env and of the preview type respectively. Without it every visitor of that console shares the
Worker's address in the API's limits (fine for a few reviewers).

### 4.4 GitHub Environments and variables (Settings → Environments)

| Environment | Deployment branches | Reviewers | Secrets (Infisical source) |
| --- | --- | --- | --- |
| `dev` (new) | `integrate/launch` only | none | `ENCORE_CLIENT_ID`, `ENCORE_CLIENT_SECRET` (`/ci`, the Encore OAuth client; same client as staging is fine) · `SEED_KEY` (= the `SeedKey` synced into the Encore env `dev`: Infisical `/services/backend` `SeedKey`, `dev` values; copy it into `/ci` as `SEED_KEY` for the dev sync) · `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (`/ci`) · `HEROUI_AUTH_TOKEN`, `UNIWIND_AUTH_TOKEN` (`/ci`) · optional public keys `VITE_GOOGLE_CLIENT_ID`, `VITE_SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_GA_ID` (leave unset: features off) |
| `preview` (new) | no restriction (pull-request refs; the workflow itself refuses forks and Dependabot) | none | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `HEROUI_AUTH_TOKEN`, `UNIWIND_AUTH_TOKEN` (`/ci`, dev values) · `EXPO_TOKEN` (`/ci`, an Expo robot token with update rights on project `academorix`) |
| `staging` | unchanged | unchanged | unchanged (at the cutover the Encore OAuth client must be allowed to deploy `staging-aws`) |
| `production` | unchanged | the owner | unchanged |

Infisical: point the native GitHub sync of `/ci` (`dev` values) at the `dev` and `preview` GitHub
Environments, the same way `/ci` `staging` syncs to `staging`.

Repository variables (Settings → Secrets and variables → Actions → Variables):

| Variable | Unset means | Set it to |
| --- | --- | --- |
| `DEV_ENCORE_ENV` | dev deploys and the dev seed are **skipped** with a notice | `dev`, once the Encore environment `dev` exists (§4.2 step 1). `staging`, `staging-aws` and production names are refused |
| `STAGING_ENCORE_ENV` | `main` keeps deploying to the Encore environment `staging` and the `academorix-<app>-staging` Workers, exactly as today | `staging-aws`, at the cutover only (§4.7); `staging-gcp` once staging moves to Google Cloud |
| `SEED_API_URL` (in the `staging` GitHub Environment) | the seed uses the environment's known address (`staging-aws`); `staging-gcp` has none yet, so the seed refuses | the staging-gcp API's address, e.g. its `https://…` Cloud Run or custom-domain URL |

**Seeding staging from CI (ACA-2016).** Nobody seeds a cloud environment by hand: Actions → **seed-staging** →
Run workflow. It runs in the `staging` GitHub Environment, uses its `SEED_KEY` secret (the Encore
environment's `SeedKey`, set by a human) and targets the Encore environment named by `STAGING_ENCORE_ENV`,
which can only be `staging-gcp` or `staging-aws` (CTO ruling, 24 Nov: plain `staging`, the old Encore Cloud
environment awaiting deletion, is not seeded; the guard step refuses every other name and an unset variable, and
the server's seed policy, `services/platform/service-kit/seed/policy.ts`, refuses production again by name: `prod`, `prod-aws`,
`production`, `production-gcp`). Fictional data only. A plain run seeds the demo world
(idempotent). **Reset** is off by default: it wipes every row of every app table, real sign-ups included, and
needs the environment's name typed in `confirm`. The run takes about half an hour and prints the coverage.
Test: `packages/academorix/cli/__tests__/deploy/seed-staging.test.mjs`.

### 4.5 Providers that must know the academorix.online hosts (before the cutover)

Add these alongside the existing staging entries (keep the old ones until the cutover is done):

| Provider | Add |
| --- | --- |
| Google Cloud `academorix-staging` → OAuth client "Academorix Sign-in (staging)" | JS origins `https://app.academorix.online`, `https://auth.academorix.online`; redirect `https://api.academorix.online/auth/callback/google` |
| Google Cloud → "Academorix Calendar (staging)" | redirect `https://api.academorix.online/integrations/calendar/google/callback` |
| Entra app "Academorix Calendar" | Web redirect `https://api.academorix.online/integrations/calendar/microsoft/callback` |
| Apple Services ID `app.academorix.signin` | domain `api.academorix.online`, return URL `https://api.academorix.online/auth/callback/apple` |
| Footbar app "Academorix Staging" | redirect `https://api.academorix.online/integrations/footbar/callback` |
| Stripe (test mode) | Connect OAuth redirect `https://app.academorix.online/stripe/connect/return`; webhook endpoints moved to `https://api.academorix.online/…` (same paths) |
| Resend / Twilio / WhatsApp / Didit webhooks (staging) | the same paths on `https://api.academorix.online` |

### 4.6 Mobile staging (at the cutover)

In Infisical `/apps/mobile` (`staging` values) set `EXPO_PUBLIC_API_URL=https://api.academorix.online`
(and, if set there, `EXPO_PUBLIC_CONSOLE_URL=https://app.academorix.online`,
`EXPO_PUBLIC_SITE_URL=https://academorix.online`), then sync to EAS
(`bash .claude/worktrees/sync-to-eas.sh staging --split`: an owner-side script outside git; `packages/academorix/cli/src/core/scripts/secrets/sync-to-eas.sh` no longer exists). New `preview` / `staging` builds and updates
then use the UAE staging API. The app's built-in defaults still name today's staging hosts, so set
all three.

Staging smoke runs (`apps/academorix/help/src/internal/standards/release-smoke-checklist.md`) take their hosts from the shell:
`SMOKE_WEB_URL=https://academorix.online`, `SMOKE_CONSOLE_URL=https://app.academorix.online`,
`SMOKE_API_URL=https://api.academorix.online`.

### 4.7 Order

**Now (changes nothing for today's staging or production):**

1. Merge this change. With no variables set, the only new thing that runs is `previews.yml`, and it
   skips until the `preview` environment has its tokens.
2. Previews: §4.2 step 3 (Encore Preview Environments), §4.3 token, §4.4 `preview` environment.
3. Dev: §4.2 step 1 (create the Encore environment `dev`), §4.4 `dev` environment, then set
   `DEV_ENCORE_ENV=dev`. The next green push to `integrate/launch` fills dev and queues its seed.

**Cutover of staging to staging-aws on academorix.online (later, in this order):**

1. `staging-aws` healthy: `https://staging-aws-academorix-xt52.encr.app/health` answers 200.
2. §4.1 DNS records, then §4.2 step 2: `https://api.academorix.online/health` answers 200.
3. §4.5 provider redirects; §4.3 token permissions on the `academorix.online` zone.
4. Set the repository variable `STAGING_ENCORE_ENV=staging-aws`. The next push to `main` rolls the
   backend out to `staging-aws` and deploys the `academorix-<app>-staging-aws` Workers.
5. `pnpm academorix deploy seed-env staging-aws`, then test `https://app.academorix.online`.
6. §4.6 mobile staging URL.
7. Only then retire the old staging: the Encore Cloud environment `staging`, the
   `academorix-<app>-staging` Workers and their hosts (`staging.console.`, `staging.ops.`,
   `staging.help.`, `staging.api.`, `staging.academorix.com`, `*.sites-staging.academorix.com`), and
   their DNS records (owner). To go back before step 7: unset `STAGING_ENCORE_ENV`.

## 5. Known limits

- **Previews:** sign in with a password. Magic links and reset links land in the recorded inbox (the
  preview's providers are fakes); Google / Apple sign-in are not registered for workers.dev hosts.
  The ops console has no preview.
- **Dev and previews have no academy hosts** (`<slug>.`): they use `?workspace=<slug>`. Academy
  websites are on staging and production only.
- **Mobile previews** need a development build (expo-dev-client); a store or internal `preview` build
  follows its own channel only.
- The Website editor's live preview frame accepts the staging and production consoles only
  (`apps/sites/renderer/src/functions/preview.function.ts`).
- **Desktop staging channel:** the desktop shell still names the old staging hosts
  (`apps/academorix/console/src-tauri/src/auth.rs` `STAGING_CONSOLE`, `links.rs`, `desktop-release.yml`). Until
  a follow-up moves them to `academorix.online`, a staging desktop build signs in against the old
  hosts: do that follow-up before step 7 of the cutover (§4.7).
- **Workspace hosts on staging-aws:** CORS is one list for every environment
  (`services/encore.app`), so it names exact `academorix.online` hosts only, never a wildcard
  (academy websites live under `<slug>.sites.academorix.online`). The two demo academies' hosts
  (`elite.`, `ace.`) are listed; any other `<slug>.academorix.online` needs its own line there, or
  uses `https://app.academorix.online/?workspace=<slug>`. So a new academy created in a
  sign-up rehearsal at `<newslug>.academorix.online` cannot call the API from its own host until
  that host is added to `services/encore.app`; rehearse on `app.academorix.online/?workspace=<slug>`.
