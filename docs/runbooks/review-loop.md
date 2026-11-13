# The owner's review loop: previews, dev, staging, production

How the owner sees work quickly while agents keep building, and where to leave feedback. Owner
direction 2026-11-13. The code: `.github/workflows/previews.yml`, `frontends.yml`, `backend.yml`,
`tools/scripts/deploy-frontends.sh`, `tools/scripts/seed-env.sh`, `services/lib/env-config.ts`
(host sets) and each app's `wrangler.jsonc`.

## 1. Which URL shows what

| Environment | Shows | Backend (Encore) | Console | Website | Ops console | Data |
| --- | --- | --- | --- | --- | --- | --- |
| **PR preview** | ONE change (that pull request) | `pr<N>`, `https://pr<N>-academorix-xt52.encr.app` | `https://pr-<N>-academorix-console-preview.academorix.workers.dev` | `https://pr-<N>-academorix-web-preview.academorix.workers.dev` (only when the PR changes the landing) | none | demo world, loads itself at start; every provider is a fake |
| **dev** | everything merged into the launch batch (`integrate/launch`) | the Encore Cloud env named `staging` (Ireland; becomes `dev`), `https://staging-academorix-xt52.encr.app` | `https://academorix-console-dev.academorix.workers.dev` | `https://academorix-web-dev.academorix.workers.dev` | `https://academorix-operator-dev.academorix.workers.dev` (help centre: `https://academorix-docs-dev.academorix.workers.dev`) | demo world, re-seeded after every deploy |
| **staging** | the release candidate (`main`) | `staging-aws` (UAE), `https://api.academorix.online` | `https://app.academorix.online` (sign-in `auth.`, academies `<slug>.academorix.online`) | `https://academorix.online` (`www.` redirects) | `https://ops.academorix.online` (help centre: `https://help.academorix.online`) | test data (seed by hand: `bash tools/scripts/seed-env.sh staging`) |
| **production** | live | `prod`, `https://api.academorix.com` | `https://app.academorix.com` | `https://academorix.com` | `https://ops.academorix.com` | real academies |

Mobile:

- **PR preview:** when a PR changes `apps/mobile` JavaScript, an EAS Update goes to the branch `pr-<N>`,
  built for that PR's API. The PR comment links its page on expo.dev (QR code). Open it in an installed
  **development build** (EAS profile `development-device`): scan the QR, or open the
  `exp+academorix://expo-development-client/?url=…` link from the comment. A PR that changes native
  config or dependencies (`app.json`, `app.config.ts`, `eas.json`, `package.json`, `modules/`) says
  **needs a new build** instead.
- **Staging:** the EAS `preview` / `staging` builds talk to `https://api.academorix.online`.
- **TestFlight / Play internal** stay release candidates from `main` only (`release.yml`).

Demo sign-in on every non-production environment: the accounts in `docs/DEMO-ACCOUNTS.md` (owner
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
3. **On the release candidate:** test **staging** (`app.academorix.online`); feedback as an issue
   titled `staging: <what>`. A fix lands through a PR, then `main`, then staging again.
4. **Production** is changed only after approval: each production deploy waits for the owner's approval
   in the GitHub Environment `production`.

## 3. How each environment is updated

```
PR opened / pushed ─▶ Encore preview pr<N> (Encore's GitHub integration)
                    └▶ previews.yml: console (+ website, + EAS Update) ─▶ ONE PR comment
PR merged into integrate/launch ─▶ CI ("encore tests" + ci.yml "verify") green
                    ├▶ backend.yml: roll out to dev (vars.DEV_ENCORE_ENV) ─▶ queue the demo seed
                    └▶ frontends.yml: academorix-<app>-dev on workers.dev
integrate/launch ─PR─▶ main ─▶ backend.yml: staging-aws (vars.STAGING_ENCORE_ENV)
                             └▶ frontends.yml: academorix-<app>-staging on academorix.online
main ─▶ production: workflow_dispatch env=prod, approved by the owner (unchanged)
```

- Dev and previews live on workers.dev, a different site from their encr.app API. The console and the
  ops console therefore serve the API on their own origin (`apps/console/worker/same-origin-api.ts`,
  `apps/operator/worker/index.ts`), so the session cookie is first-party and host-only. Better Auth
  trusts exactly that environment's console (env-config `trustedOrigins`), never `*.workers.dev`.
- Staging (`academorix.online`) is the production host map on its own registrable domain: the session
  cookie is `Domain=academorix.online` and never reaches `academorix.com`.
- Nothing in CI creates DNS: staging and production Workers use **zone routes**, dev and previews use
  workers.dev only. DNS records are made by the owner by hand (§4.1).
- The dev seed is queued after each dev rollout (`seed-env.sh dev --no-wait`, idempotent, one run at a
  time). A preview seeds itself at start (`services/platform/tenancy/preview-seed.ts`).
- Preview cleanup when a PR closes: the comment says the links are retired, and the EAS branch
  `pr-<N>` is deleted. Encore deletes the `pr<N>` environment itself; Cloudflare keeps only the newest
  1000 version aliases per Worker, so old `pr-<N>` aliases age out on their own.

## 4. Owner setup (one time)

Everything below is a human step; agents never change DNS, secrets or Encore / Cloudflare settings.

### 4.1 DNS records for `academorix.online` (Cloudflare zone `965410cd2a1c61d2c14382a12d99e737`, empty today)

| Type | Name | Content | Proxy status | Serves |
| --- | --- | --- | --- | --- |
| `AAAA` | `@` (`academorix.online`) | `100::` | Proxied | website (academorix-web-staging, route `academorix.online/*`) |
| `AAAA` | `www` | `100::` | Proxied | website, redirects to the apex (route `www.academorix.online/*`) |
| `AAAA` | `app` | `100::` | Proxied | console (academorix-console-staging) |
| `AAAA` | `auth` | `100::` | Proxied | console sign-in screens |
| `AAAA` | `console` | `100::` | Proxied | console (301 to `app.`) |
| `AAAA` | `ops` | `100::` | Proxied | ops console (academorix-operator-staging, route `ops.academorix.online/*`) |
| `AAAA` | `*` | `100::` | Proxied | academy hosts `<slug>.academorix.online` (console route `*.academorix.online/*`) |
| `CNAME` | `api` | the target Encore shows when you add the custom domain (§4.2) | **DNS only** (grey) | staging API (staging-aws). Must stay grey: a proxied `api` would be caught by the console's wildcard route |
| `AAAA` | `*.sites` | `100::` | Proxied | academy websites `<slug>.sites.academorix.online` (academorix-sites-staging). Needs a certificate for `*.sites.academorix.online`: Universal SSL covers one level only, so order an Advanced Certificate (SSL/TLS → Edge Certificates → Order Advanced Certificate, hosts `*.sites.academorix.online`) or skip this row until staging needs academy websites |
| `AAAA` | `help` | `100::` | Proxied | help centre (academorix-docs-staging, route `help.academorix.online/*`) |

Recommended, so nobody can send mail as the domain (it sends none): `TXT @ "v=spf1 -all"` and
`TXT _dmarc "v=DMARC1; p=reject"`.

The free Universal SSL certificate is already active for `academorix.online` and `*.academorix.online`.
SSL/TLS mode: **Full (strict)**.

### 4.2 Encore

1. **Staging = `staging-aws`.** Encore → app `academorix-xt52` → environment `staging-aws` → Settings →
   Custom Domains → add `api.academorix.online`; create the `api` CNAME of §4.1 with the target Encore
   shows (DNS only). Then `curl https://api.academorix.online/health` answers 200.
2. **Dev = the Encore Cloud environment `staging`** (no custom domain; its URL is
   `https://staging-academorix-xt52.encr.app`). Settings → Git: keep **push-to-deploy off** (backend.yml
   rolls it out). Its custom domain `staging.api.academorix.com` is no longer used by the backend; remove
   it (and its DNS record) once dev runs from integrate/launch. To recreate it later under the name
   `dev`: create an Encore Cloud environment `dev` (type Development), sync its secrets
   (`bash tools/scripts/secrets/sync-to-encore.sh dev env=dev`), set the repository variable
   `DEV_ENCORE_ENV=dev`; the URLs become `https://dev-academorix-xt52.encr.app`.
3. **Per-PR preview environments.** Encore → app → Settings → GitHub: connect
   `figentra/academorix-legacy` if it is not, and turn on **Preview Environments** for pull requests.
   Each PR then gets the environment `pr<N>` at `https://pr<N>-academorix-xt52.encr.app` (previews.yml
   derives the URL from the PR number), deleted when the PR closes. Preview secrets are the Encore
   "preview" type: `bash tools/scripts/secrets/sync-to-encore.sh dev pr` (at least `BetterAuthSecret`,
   `DemoAccountPassword`, `SeedKey`; providers stay fake there whatever their values).

### 4.3 Cloudflare API token (`CLOUDFLARE_API_TOKEN`, Infisical `/ci`)

Add to the token the deploys use (dev, preview and staging values): **Zone → Workers Routes → Edit**
and **Zone → Zone → Read** on `academorix.online`; account **Workers Scripts → Edit**, **Workers KV
Storage → Edit**, **D1 → Edit** (the landing's page cache on dev and previews is created on first
deploy by `tools/scripts/cf-cache-bindings.mjs`). Optional: Workers & Pages → `academorix-*-preview`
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
| `dev` (new) | `integrate/launch` only | none | `ENCORE_CLIENT_ID`, `ENCORE_CLIENT_SECRET` (`/ci`, the Encore OAuth client; same client as staging is fine) · `SEED_KEY` (= the `SeedKey` Encore holds for the dev env: `/services/backend` `SeedKey` of `staging` while dev is the Encore env `staging`; copy it into `/ci` as `SEED_KEY` for the dev sync) · `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (`/ci`) · `HEROUI_AUTH_TOKEN`, `UNIWIND_AUTH_TOKEN` (`/ci`) · optional public keys `VITE_GOOGLE_CLIENT_ID`, `VITE_SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_GA_ID` (leave unset: features off) |
| `preview` (new) | no restriction (pull-request refs; the workflow itself refuses forks and Dependabot) | none | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `HEROUI_AUTH_TOKEN`, `UNIWIND_AUTH_TOKEN` (`/ci`, dev values) · `EXPO_TOKEN` (`/ci`, an Expo robot token with update rights on project `academorix`) |
| `staging` | unchanged | unchanged | unchanged (the Encore OAuth client must be allowed to deploy `staging-aws`) |
| `production` | unchanged | the owner | unchanged |

Infisical: point the native GitHub sync of `/ci` (`dev` values) at the `dev` and `preview` GitHub
Environments, the same way `/ci` `staging` syncs to `staging`.

Repository variables (Settings → Variables), both optional:

| Variable | Default | Meaning |
| --- | --- | --- |
| `DEV_ENCORE_ENV` | `staging` | the Encore environment dev rolls out to (set `dev` once §4.2 step 2 is done) |
| `STAGING_ENCORE_ENV` | `staging-aws` | the Encore environment staging rolls out to |

### 4.5 Providers that must know the new staging hosts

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

### 4.6 Mobile staging

In Infisical `/apps/mobile` (`staging` values) set `EXPO_PUBLIC_API_URL=https://api.academorix.online`
(and, if set there, `EXPO_PUBLIC_CONSOLE_URL=https://app.academorix.online`,
`EXPO_PUBLIC_SITE_URL=https://academorix.online`), then sync to EAS
(`bash tools/scripts/secrets/sync-to-eas.sh --split`). New `preview` / `staging` builds and updates
then use the UAE staging API. The app's defaults (`apps/mobile/lib/console-url.ts`, `site-url.ts`)
already say `academorix.online`.

Staging smoke runs (`docs/standards/release-smoke-checklist.md`) take their hosts from the shell:
`SMOKE_WEB_URL=https://academorix.online`, `SMOKE_CONSOLE_URL=https://app.academorix.online`,
`SMOKE_API_URL=https://api.academorix.online`.

### 4.7 Order

1. §4.1 DNS + §4.2 step 1 (custom domain), §4.3 token, §4.4 environments, then merge this change.
2. The next green push to `integrate/launch` fills dev; the next PR gets its review links.
3. Staging moves to `academorix.online` with the next push to `main`: do §4.5 and §4.6 before it, and
   re-seed staging after (`bash tools/scripts/seed-env.sh staging`).
4. After that, the old staging hosts (`staging.console.`, `staging.ops.`, `staging.api.`,
   `staging.academorix.com`, `*.sites-staging.academorix.com`) can be detached from their Workers and
   their DNS records deleted (owner).

## 5. Known limits

- **Previews:** sign in with a password. Magic links and reset links land in the recorded inbox (the
  preview's providers are fakes); Google / Apple sign-in are not registered for workers.dev hosts.
  The ops console has no preview.
- **Dev and previews have no academy hosts** (`<slug>.`): they use `?workspace=<slug>`. Academy
  websites are on staging and production only.
- **Mobile previews** need a development build (expo-dev-client); a store or internal `preview` build
  follows its own channel only.
- The Website editor's live preview frame accepts the staging and production consoles only
  (`apps/sites/lib/preview.ts`).
- **Desktop staging channel:** the desktop shell still names the old staging hosts
  (`apps/console/src-tauri/src/auth.rs` `STAGING_CONSOLE`, `links.rs`, `desktop-release.yml`). Until
  a follow-up moves them to `academorix.online`, a staging desktop build signs in against the old
  hosts, which stop being staging at step 3 of §4.7.
- **Until `main` carries this change**, a push to `main` still rolls out to the Encore Cloud env
  `staging` (now dev) with the old `backend.yml`; dev is then overwritten by the next green push to
  `integrate/launch`.
