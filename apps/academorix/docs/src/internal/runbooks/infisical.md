# Infisical — the secrets vault: setup, rebuild, rotation — owner runbook

Infisical is the one place every Academorix secret value lives. This page explains the whole setup and how to
rebuild it from nothing. It names secrets. It never shows a value.

Written 2026-11-21 from `origin/main` at commit `f59aff565` plus the owner's console facts of the same day.
Anything the code or the docs can't prove is marked **to confirm** and collected in section 9.

**Who does what.** The owner is the only Infisical admin. The owner types every value, sets up every sync, and
approves production actions. Agents and the Factory Operator never see, set or read a value; they use names only
(`.agents/rules/secrets.md`, AGENTS.md rule 8). Nobody runs `infisical secrets get`, `infisical export` or
`encore secret set` on an agent's behalf.

## Overview

| # | Section | Who |
| --- | --- | --- |
| 1 | What Infisical is for, and the rule | everyone |
| 2 | Architecture | everyone |
| 3 | Inventory: what is stored where | owner |
| 4 | The five GitHub syncs and the CI identity | owner |
| 5 | Rebuild from scratch | owner |
| 6 | Procedures: rotate, add an app or environment, add an AWS sync, offboard | owner |
| 7 | Free plan: limits and how we compensate | owner |
| 8 | Checks and alerts | owner, Head of Engineering |
| 9 | Open items and "to confirm" | owner |

## 1. What Infisical is for, and the rule

Infisical is our single source of truth for secrets: provider tokens, signing keys, cloud keys, CI tokens and
the values the backend reads. Everything else (GitHub, AWS, Encore, Cloudflare Workers, EAS) holds a **copy**
that Infisical or one of our scripts puts there.

**The rule: a value is typed only into Infisical.** Never into GitHub, AWS, Encore, a Worker dashboard, a file, a
chat or a ticket. If a value lands anywhere else, treat it as exposed and rotate it (section 6.1). Two
exceptions are documented elsewhere and stay the only ones: the CI cache tokens are generated in AWS and copied
to Infisical by hand, and the GlitchTip first-login password
(`apps/academorix/docs/src/internal/runbooks/uae-environment-checklist.md`, step 9 and Gaps G23).

Three kinds of secret, three mechanisms, never a fourth (`.agents/rules/secrets.md`):

| Kind | Lives in | How it gets to the app |
| --- | --- | --- |
| Application secret (provider keys, signing keys) | Infisical `/services/backend` | `sync-to-encore.sh` copies it into Encore's secret manager; code reads `secret("Name")` through `readAppSecret()` |
| CI and deploy value | Infisical `/ci` | GitHub sync into GitHub Environment secrets; one workflow also signs in with OIDC |
| Developer and MCP token | Infisical `/agents` (Development only) | `packages/academorix/cli/src/core/scripts/deploy/mcp.sh` injects it into the tool; agents never read it |

The Infisical project is on the **EU instance**, `https://eu.infisical.com` (`.github/actions/vault-secrets/action.yml`
sets `domain`; `cbc6fc6270:docs/history/HANDOVER.md` 6.2). The CLI needs `infisical login` against it, run from the main checkout,
which holds the untracked `.infisical.json` (it is in `.gitignore` and `.easignore`).

## 2. Architecture

```
                         Infisical (EU)  eu.infisical.com
          organisation "Figentra Technologies FZ-LLC" / project "academorix-legacy"
          environments: Development (dev) | Staging (staging) | Production (prod)
  folders: /ci   /services/backend   /infra   /apps/academorix/landing   /apps/academorix/mobile   /agents
     |            |                    |          |            |            |
     |            |                    |          |            |            +--> packages/academorix/cli/src/core/scripts/deploy/mcp.sh (MCP tokens, dev only)
     |            |                    |          |            +--> sync-to-eas.sh -> EAS env (mobile build)   [script not in repo]
     |            |                    |          +--> sync-to-worker.sh -> Worker academorix-web (landing)
     |            |                    +--> sync-secrets.sh -> AWS Secrets Manager (me-central-1, eu-west-1)
     |            |                                            -> infra platform: ops tools, status page, CI cache,
     |            |                                               Docker Hub pull-through (infra-platform.yml restart)
     |            +--> sync-to-encore.sh -> Encore secret manager (staging, staging-aws, prod, production-aws, dev)
     |            |                         -> backend (Encore deploy via backend.yml)
     |            +--> sync-edge-secret.sh -> Workers: landing, academy sites, console (EDGE_WORKER_SHARED_SECRET)
     |
     +--[A] GitHub App sync, 5 syncs --> GitHub Environments of academorix/academorix-legacy
     |        staging, production, desktop-staging, desktop-production, mobile-production
     |           staging / production  --> backend.yml (Encore rollout), frontends.yml (console, landing,
     |                                      operator, sites, docs), video-worker.yml (AWS role ARNs)
     |           desktop-*             --> desktop-release.yml publish job (Tauri desktop: R2 upload)
     |           mobile-production     --> release.yml (EAS build and submit)
     |
     +--[B] GitHub OIDC, no stored token --> .github/actions/vault-secrets (env staging or prod, path /ci)
              --> desktop-release.yml build job (Tauri and signing values; HEROUI/UNIWIND tokens)
```

Notes on the picture:

- `[A]` is the main path today. The workflows read `${{ secrets.NAME }}` from the GitHub Environment the sync fills.
- `[B]` is used by one workflow today: `desktop-release.yml` (`vault-secrets` step). `backend.yml`, `frontends.yml`,
  `video-worker.yml` and `release.yml` still say "via OIDC" in their header comments, but read GitHub Environment
  secrets. The comments are out of date (checked on `f59aff565`).
- The scripts in `packages/academorix/cli/src/core/scripts/secrets/` and `infra/platform/scripts/` run on the **owner's Mac** with the owner's
  `infisical login`. CI never runs them.
- AWS access from CI is a separate trust (GitHub OIDC to IAM roles, `infra-platform.md` section 3). It does not use Infisical.

Who consumes what, by app:

| App | What it reads | Through |
| --- | --- | --- |
| Backend (Encore, `academorix-xt52`) | `/services/backend` values | `sync-to-encore.sh`; deploy auth from `/ci` `ENCORE_CLIENT_ID` / `ENCORE_CLIENT_SECRET` |
| Web (landing, `apps/academorix/landing`) | build keys in `/ci`; runtime values in `/apps/academorix/landing` | GitHub sync; `sync-to-worker.sh` |
| Console (`apps/academorix/console`) | build keys in `/ci`; `EDGE_WORKER_SHARED_SECRET` | GitHub sync; `sync-edge-secret.sh` |
| Operator, sites, docs | `CLOUDFLARE_*` and build keys in `/ci` | GitHub sync (`frontends.yml`) |
| Mobile (EAS) | `HEROUI_AUTH_TOKEN`, `UNIWIND_AUTH_TOKEN`, `EXPO_TOKEN`, `/apps/academorix/mobile` | GitHub sync (`release.yml`); EAS secrets by hand-run script |
| Desktop (Tauri) | signing and notarisation values, R2 upload keys | OIDC (`/ci`) and GitHub sync |
| Video worker | `VIDEO_CI_ROLE_ARN`, `VIDEO_ENCORE_ROLE_ARN` (`/ci`); `VideoWorkerCallbackSecret` (`/services/backend`) | GitHub sync; `sync-to-encore.sh` |
| Infra platform (AWS CDK apps) | `/infra` values | `sync-secrets.sh` into Secrets Manager |

## 3. Inventory

Names only. "Env" is the Infisical environment: Dev = Development, Stg = Staging, Prod = Production.
Sources: the workflows named in the "Consumed by" column, `infra/platform/scripts/sync-secrets.sh`,
`packages/academorix/cli/src/core/scripts/secrets/*`, and the runbooks listed in section 1.

### 3.1 Folder `/ci` (read by CI)

| Folder | Env | NAME | Consumed by | Owner / notes |
| --- | --- | --- | --- | --- |
| `/ci` | Stg, Prod (Dev: empty) | `ENCORE_CLIENT_ID`, `ENCORE_CLIENT_SECRET` | `backend.yml` rollout job (GitHub Environments `staging`, `production`) | Encore OAuth client. Stg set 2026-11-21, client "github-ci staging 2026-11-21", role Deployer. **Dev and Prod are empty.** Prod gets its own client when `production-aws` exists (ACA-96) |
| `/ci` | Stg, Prod | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | `frontends.yml`; `previews.yml`; `packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh`, `api-waf.mjs` | Owner. Token scopes in `apps/academorix/docs/src/internal/runbooks/staging.md` and `apps/academorix/docs/src/internal/runbooks/review-loop.md` 4.3. Dev values: to confirm |
| `/ci` | Stg, Prod | `HEROUI_AUTH_TOKEN`, `UNIWIND_AUTH_TOKEN` | `./.github/actions/setup` in `ci.yml`, `e2e.yml`, `full-checks.yml`, `frontends.yml`, `previews.yml`, `release.yml`, `desktop-release.yml`, `mobile-e2e.yml`, `update-snapshots.yml`, `desktop-e2e.yml`; also EAS secrets | Licence tokens, CI/CD kind, not personal. **Workflows with no `environment:` read repository-level secrets: to confirm how those get the value** |
| `/ci` | Stg, Prod | `VITE_GOOGLE_CLIENT_ID`, `VITE_SENTRY_DSN`, `VITE_WEB_PUSH_PUBLIC_KEY`, `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_GA_ID` | `frontends.yml` build env | Public build values, optional. Placeholder `__unset__` means "off" (`deploy-frontends.sh`) |
| `/ci` | Stg, Prod | `VITE_POSTHOG_KEY`, `VITE_POSTHOG_HOST`, `NEXT_PUBLIC_POSTHOG_KEY`, `VITE_META_PIXEL_ID`, `VITE_GOOGLE_ADS_ID`, `VITE_GOOGLE_ADS_SIGNUP_LABEL`, `NEXT_PUBLIC_META_PIXEL_ID`, `NEXT_PUBLIC_GOOGLE_ADS_ID`, `NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL`, `CRM_HANDOFF` | `deploy-frontends.sh` (`OPTIONAL_KEYS`); header of `frontends.yml` | Public or flag values. `frontends.yml` does not map them in its `env:` block: to confirm they reach the CI build |
| `/ci` | Dev | `SEED_KEY` | `backend.yml` "Seed the demo world (dev)" (GitHub Environment `dev`) | Copy of the dev `SeedKey`. The `dev` GitHub Environment has **no sync** (section 4): to confirm |
| `/ci` | Stg, Prod | `VIDEO_CI_ROLE_ARN`, `VIDEO_ENCORE_ROLE_ARN` | `video-worker.yml` (`staging`, `production`) | Role ARNs from the CDK outputs. `apps/academorix/docs/src/internal/runbooks/video-worker.md` 6 |
| `/ci` | Stg, Prod | `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | `desktop-release.yml` build (OIDC) | Updater signing. Public key is the repository variable `ACADEMORIX_UPDATER_PUBKEY` |
| `/ci` | Prod | `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | `desktop-release.yml` macOS build | Production never ships an unsigned Mac build |
| `/ci` | Stg, Prod (optional) | `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TENANT_ID`, `LINUX_GPG_PRIVATE_KEY`, `LINUX_GPG_PASSPHRASE` | `desktop-release.yml` | Windows ships unsigned at launch (owner decision) |
| `/ci` | Stg, Prod | `R2_DOWNLOADS_ACCESS_KEY_ID`, `R2_DOWNLOADS_SECRET_ACCESS_KEY` | `desktop-release.yml` publish job (`desktop-staging`, `desktop-production`) | R2 token limited to bucket `academorix-downloads`. Header says "GitHub secrets of the environment": to confirm the source is `/ci` |
| `/ci` | Prod, Dev | `EXPO_TOKEN` | `release.yml` mobile-build (`mobile-production`); `previews.yml` mobile (`preview`) | Expo robot token. `apps/academorix/docs/src/internal/blueprints/mobile-app-publishing.md` says absent today: to confirm |
| `/ci` | Stg | `DEMO_PASSWORD`, `EMAIL_SARA`, `EMAIL_LINA`, `EMAIL_ZAIN`, `EMAIL_HESSA`, `EMAIL_REEM` | `mobile-e2e.yml`; exported and masked by `vault-secrets` | Staging persona sign-in. The job has no `environment:`: to confirm how GitHub gets them |
| `/ci` | Stg | `TURBO_API`, `TURBO_TEAM`, `TURBO_READ_TOKEN` | `ci.yml` remote cache step (off unless `TURBO_REMOTE_CACHE=true`) | Docs (`infra-platform.md` 10, checklist step 9) say `TURBO_TOKEN_READ`; `ci.yml` reads `TURBO_READ_TOKEN`. **Name drift: to confirm** |
| `/ci/cache-write` | Stg | `TURBO_API_WRITE`, `TURBO_TOKEN_WRITE` | push jobs on `main` and `integrate/*` only (proposed) | Proposed folder, own identity bound to those refs. Not built: to confirm |
| `/ci` | Stg, Prod (optional) | `SANITY_DEPLOY_TOKEN` | Sanity Studio deploys | `apps/academorix/docs/src/internal/runbooks/staging.md`. To confirm it is set |

### 3.2 Folder `/services/backend` (Encore secrets)

All Encore environments read these. Encore `staging-aws` assumes Infisical Staging, and `production-aws` assumes
Production (`apps/academorix/docs/src/internal/runbooks/cloudflare-stream-setup.md`). Encore refuses to provision while a declared secret is
undefined, so an **empty value is allowed and synced** ("provider off").

| Folder | Env | NAME | Consumed by | Owner / notes |
| --- | --- | --- | --- | --- |
| `/services/backend` | Dev, Stg, Prod | the generated keys: `BetterAuthSecret`, `BetterAuthApiKey`, `CalendarTokenEncryptionKey`, `FootbarTokenEncryptionKey`, `ProviderCredentialKey`, `SettingsEnvelopeKey`, `ZatcaCredentialKey`, `WebhookSecretKeyring`, `SsoSecretKeyring`, `PickupCodePepper`, `RecordQrSigningKey`, `LeadUnsubscribeSigningKey`, `ShortLinkSigningKey`, `SitesRevalidateToken`, `EdgeWorkerSharedSecret`, `FootbarWebhookPathToken`, `SeedKey`, `VideoWorkerCallbackSecret` | backend via `sync-to-encore.sh` | Owner generates one per environment, never reused between staging and prod (`integrations-and-secrets.md`). Format rules in `check-secrets.sh` |
| `/services/backend` | Dev, Stg, Prod | `DemoAccountPassword` | backend; staging smoke test; store review login | 12 to 128 characters. Also read by `seed-env.sh` |
| `/services/backend` | Dev, Stg, Prod | payments and messaging: `StripeSecretKey`, `StripeTestSecretKey`, `StripeWebhookSecret`, `StripeTestWebhookSecret`, `StripeConnectWebhookSecret`, `StripeTestConnectWebhookSecret`, `StripeBillingWebhookSecret`, `StripeConnectClientId`, `TwilioAccountSid`, `TwilioApiKeySid`, `TwilioApiKeySecret`, `TwilioAuthToken`, `TwilioVerifyServiceSid`, `UnifonicAppSid`, `UnifonicWebhookSecret`, `ResendApiKey`, `ResendWebhookSecret`, `SesAccessKeyId`, `SesSecretAccessKey`, `WhatsAppAccessToken`, `WhatsAppAppSecret`, `WhatsAppWebhookVerifyToken`, `SlackOpsWebhook` | backend | Staging uses test keys, prod live keys (`check-secrets.sh`) |
| `/services/backend` | Dev, Stg, Prod | sign-in and identity: `GoogleClientSecret`, `GoogleCalendarClientSecret`, `MicrosoftClientSecret`, `MicrosoftCalendarClientSecret`, `AppleSignInPrivateKey`, `AppleSignInKeyId`, `AppleTeamId`, `AppleClientSecret`, `UaePassClientId`, `UaePassClientSecret`, `DiditApiKey`, `DiditKybWorkflowId`, `DiditKycWorkflowId`, `DiditWebhookSecret` | backend | Owner; each provider's console issues the value |
| `/services/backend` | Dev, Stg, Prod | wallets, push, marketing: `AppleWalletCertificate`, `AppleWalletPassTypeId`, `AppleWalletPrivateKey`, `AppleWalletTeamId`, `AppleWalletWwdrCertificate`, `GoogleWalletIssuerId`, `GoogleWalletPrivateKey`, `GoogleWalletServiceAccountEmail`, `WebPushVapidPrivateKey`, `ExpoAccessToken`, `MetaConversionsApiToken`, `Ga4MeasurementProtocolSecret`, `GoogleAdsDeveloperToken`, `GoogleAdsOAuthClientSecret`, `GoogleAdsRefreshToken` | backend | Google Wallet and OCR are off by data-residency decision; leave empty |
| `/services/backend` | Dev, Stg, Prod | AI and tools: `AnthropicApiKey`, `BedrockApiKey`, `ContextDevApiKey`, `SanityOpsToken`, `CloudflareApiToken`, `CloudflareStream`, `TwentyApiKey`, `TwentyBaseUrl`, `ChatwootIdentityValidationToken`, `FootbarClientSecret`, `IntercomIdentitySecret` | backend | `BedrockApiKey` expires every 90 days: write the expiry date in the Infisical comment. `ContextDevApiKey` stays unset until the DPIA is signed. `IntercomIdentitySecret` is removed after the code is gone (ADR 0055). `CloudflareStream` uses `off`, not empty |
| `/services/backend` | Stg, Prod | `ScanAwsAccessKeyId`, `ScanAwsSecretAccessKey`, `OcrAwsAccessKeyId`, `OcrAwsSecretAccessKey` | backend (upload scan, document scan) | AWS IAM user keys, rotate every 90 days (`infra-platform.md` 7) |

The live list of names is the `secret("…")` declarations in `services/`. List them (names only) with
`node packages/academorix/cli/src/core/scripts/secrets/doctor.script.mjs`. If this table and that list differ, the code wins.

#### The reserved value `unset` (feature off, ACA-2736)

Where a value can't be left empty, a secret whose feature is off holds the exact text `unset` (lower case,
nothing around it). `readAppSecret()` reads it as missing, exactly like an empty value
(`services/platform/service-kit/secret-sentinel.ts`), so it never authenticates a webhook, signs a token or a link, or makes a
channel look ready: the channel's readiness names it as missing even where its `ai.*` flag is on. Only the exact
value counts: `Unset` or ` unset` would be read as a real secret, so copy it exactly. It is never logged, and no
user-facing error names it.

The owner's plan: these seven are `unset` in Staging and Production until their feature is switched on, then
replaced by the real value (and synced) before the flag goes on:

| NAME | Feature (flag) | Real value when switched on |
| --- | --- | --- |
| `OAuthSigningKey` | outside assistants' OAuth (`ai.oauth`) | Ed25519 private JWK (`{"kty":"OKP","crv":"Ed25519","d":…,"x":…}`); `unset`: the authorization server answers "temporarily unavailable" and issues nothing |
| `OAuthSigningKeyPrevious` | key rotation of the above | the previous Ed25519 private JWK during a rotation; `unset`: there is no previous key |
| `AssistantApprovalLinkKey` | assistant approval links by email | 32 random bytes, base64 (`openssl rand -base64 32`); `unset`: no email links are offered (approve in the app) |
| `TelegramAssistantBotToken` | `ai.channels.telegram` | the BotFather token (`integrations-and-secrets.md`, Telegram); `unset`: the webhook processes nothing |
| `TelegramAssistantWebhookSecret` | `ai.channels.telegram` | `openssl rand -hex 32`; `unset`: every webhook request is refused |
| `WhatsAppAssistantAccessToken` | `ai.channels.whatsapp` (assistant number) | the assistant number's system-user token; `unset`: the assistant sender is not used |
| `AppleMessagesWebhookSecret` | `ai.channels.apple` | the MSP's webhook signing secret (after ACA-2757); `unset`: every webhook request is refused |

### 3.3 Other folders

| Folder | Env | NAME | Consumed by | Owner / notes |
| --- | --- | --- | --- | --- |
| `/infra` | Prod | `OPS_TUNNEL_TOKEN`, `OPS_SMTP_PASSWORD`, `STATUS_TUNNEL_TOKEN`, `STATUS_SMTP_PASSWORD`, `STATUS_SLACK_WEBHOOK_URL` (optional), `CI_CACHE_TUNNEL_TOKEN`, `DOCKERHUB_PULL_CREDENTIALS` | `sync-secrets.sh` into AWS (map in section 6.3) | Owner. `DOCKERHUB_PULL_CREDENTIALS` is JSON with keys `username` and `accessToken` |
| `/infra` | Prod (by default) | `OPS_STAGING_TUNNEL_TOKEN`, `OPS_STAGING_SMTP_PASSWORD` | `sync-secrets.sh`, only with `OPS_APPS_STAGING=true` | The script reads every name from `prod:/infra` unless `INFISICAL_ENV` is set |
| `/apps/academorix/landing` | Stg, Prod | `SANITY_API_READ_TOKEN`, `SANITY_REVALIDATE_SECRET`, `ResendApiKey` | `sync-to-worker.sh` into Worker `academorix-web` | Owner |
| `/apps/academorix/mobile` | Stg, Prod | `EXPO_PUBLIC_CHATWOOT_BASE_URL`, `EXPO_PUBLIC_CHATWOOT_WEBSITE_TOKEN` | `sync-to-eas.sh` (EAS environment) | `ops-integrations-uae.md`. The script is not on `origin/main`: to confirm where it lives |
| `/agents` | Dev | `HEROUI_PERSONAL_TOKEN`, the Buffer key, other MCP tokens, `FIGBOT_*` bot credentials (names per `packages/academorix/cli/src/core/scripts/bots/figbot`) | `packages/academorix/cli/src/core/scripts/deploy/mcp.sh`, `packages/academorix/cli/src/core/scripts/bots/figbot` | Developer tokens. Agents never read them |
| `/academorix` | to confirm | old copy folder used by `.agents/bin/sync-secrets.sh` | owner helper (untracked) | `HANDOVER.md` 6.2. May be retired: to confirm |
| `/services/backend/regions/<id>` | per region | region-only keys and keyrings | `sync-to-encore.sh --region <id>` | Designed in ADR 0046; not built: to confirm |

## 4. Syncs and the CI identity

### 4.1 The five GitHub syncs (owner's console, 2026-11-21)

All five have destination repository **`academorix/academorix-legacy`**. They pointed at the old
`figentra/academorix-legacy` until today and showed "Failed to Sync" unnoticed.

| # | Source (project `academorix-legacy`) | Destination GitHub Environment | Workflows it feeds |
| --- | --- | --- | --- |
| 1 | `/ci` Production | `desktop-production` | `desktop-release.yml` publish job and build job (production channel) |
| 2 | `/ci` Staging | `desktop-staging` | `desktop-release.yml` (staging channel) |
| 3 | `/ci` Production | `mobile-production` | `release.yml` mobile-build |
| 4 | `/ci` Production | `production` | `backend.yml`, `frontends.yml`, `video-worker.yml` (production, after `/approve`) |
| 5 | `/ci` Staging | `staging` | `backend.yml`, `frontends.yml`, `video-worker.yml`, `infra-platform.yml` environment gate |

Two things to know:

- **A sync copies the whole folder.** Every name in `/ci` Production lands in all three production-side
  environments (`production`, `mobile-production`, `desktop-production`), and every `/ci` Staging name lands in
  `staging` and `desktop-staging`. For example the Encore client secret also sits in the desktop and mobile
  environments. To confirm: whether Infisical's GitHub sync offers a name filter or key schema to narrow this.
- **Not covered by any sync:** the GitHub Environments `dev` and `preview` (`apps/academorix/docs/src/internal/runbooks/review-loop.md` 4.4
  expects `/ci` Development to feed them), and **repository-level secrets** (`ci.yml`, `e2e.yml`, `mobile-e2e.yml`
  and others read `secrets.NAME` with no environment). Where those values come from is **to confirm** (section 9).

### 4.2 The GitHub App connection

The syncs use an Infisical **App Connection** to GitHub (the GitHub App), installed on the GitHub organization
`academorix`. A sync fails when the App is not installed on the organization that owns the destination
repository, or has no access to the repository. That is how a repository move breaks syncs.

### 4.3 The CI machine identity (OIDC)

From `.github/actions/vault-secrets/action.yml`, `.github/workflows/desktop-release.yml` and `apps/academorix/docs/src/internal/runbooks/staging.md`:

| Item | Value |
| --- | --- |
| Where | Infisical organization, **Access Control** then **Identities**; the identity behind the repository variable `INFISICAL_IDENTITY_ID` (identity name: to confirm) |
| Login method | OIDC Auth (GitHub's token issuer); no stored token anywhere |
| Instance | `https://eu.infisical.com` |
| Repository variables (not secrets) | `INFISICAL_IDENTITY_ID`, `INFISICAL_PROJECT_SLUG`, `TURBO_TEAM` |
| Trust on repository | subject pattern `repo:academorix@298895523/academorix-legacy@1394036842:*` (immutable subject, set by the repository's OIDC subject customisation, `infra-platform.md` 3), or a bound claim `repository` = `academorix/academorix-legacy`. Actual value in the console: to confirm |
| Trust on branch / environment | none in the pattern: any job in the repository with `id-token: write` can sign in. The action takes `env-slug` from the job (`staging` or `prod`). Narrower trust is possible only by tightening the subject (for example `…:environment:desktop-production:*`) |
| Folders it reads | path `/ci`, environments Staging and Production |
| One identity or two | the workflow passes one `INFISICAL_IDENTITY_ID` for both environments, so one identity: to confirm |
| Audience / other claims | to confirm |
| Used by | `desktop-release.yml` build job. `vault-secrets` is a no-op with a notice while `vars.INFISICAL_IDENTITY_ID` is unset |

## 5. Rebuild from scratch

Time: about 90 minutes plus provider logins. Do the steps in order. Nothing here needs a value until step 7.

1. **Organisation.** <https://eu.infisical.com> → sign up or sign in → **Create organization** → name
   `Figentra Technologies FZ-LLC`. You are the only admin. Turn on two-factor sign-in for your login.
2. **Project.** In the organisation → **Add new project** → type **Secrets Management** → name
   `academorix-legacy`. Note the project **slug** shown in **Project settings**: it goes into the repository
   variable `INFISICAL_PROJECT_SLUG` (step 6).
3. **Environments.** **Project settings** → **Environments**. Keep exactly three: **Development** (slug `dev`),
   **Staging** (slug `staging`), **Production** (slug `prod`). The scripts and `vault-secrets` use these slugs.
4. **Folders.** **Secrets** → pick an environment → **Add folder**. Create in each of the three environments:
   `/ci`, `/services/backend`, `/infra`, `/apps/academorix/landing`, `/apps/academorix/mobile`. Create `/agents` in Development only.
   (A folder is per environment; make it in each.)
5. **GitHub App connection.**
   1. **Organization settings** → **App Connections** → **Add connection** → **GitHub** → method **GitHub App**.
   2. GitHub opens. Choose the organization **`academorix`** (not `figentra`) → **Install**. Give it access to
      `academorix/academorix-legacy` only.
   3. Back in Infisical, name the connection `github-academorix` and save. Menu wording follows Infisical's current
      screens and may differ slightly: to confirm.
6. **The five syncs.** Project `academorix-legacy` → **Integrations** → **Secret Syncs** → **Add Sync** → **GitHub**.
   For each row use the connection from step 5, destination repository `academorix/academorix-legacy`, scope
   **Environment**, and the GitHub Environment name. Create the GitHub Environments first
   (**GitHub** → repository **Settings** → **Environments** → **New environment**, exact names) if they don't exist.

   | # | Source environment | Source path | Destination environment |
   | --- | --- | --- | --- |
   | 1 | Production | `/ci` | `desktop-production` |
   | 2 | Staging | `/ci` | `desktop-staging` |
   | 3 | Production | `/ci` | `mobile-production` |
   | 4 | Production | `/ci` | `production` |
   | 5 | Staging | `/ci` | `staging` |

   Then also set, with the same method: GitHub Environment settings from `apps/academorix/docs/src/internal/runbooks/uae-environment-checklist.md`
   step 11 (`production`: deployment branches `main` only), and the repository variables in step 8 below.
   Auto-sync and overwrite options: leave Infisical's defaults except "overwrite" so Infisical stays the source of
   truth; exact option names: to confirm. Open each sync → confirm its state reads **Synced**, not **Failed to Sync**.
7. **The CI identity.**
   1. **Organization** → **Access Control** → **Identities** → **Create identity** → name `github-ci-academorix`
      → role: the lowest built-in role the plan offers (the free plan has no custom roles, section 7).
   2. Open it → **Authentication** → **Add** → **OIDC Auth**. Issuer: GitHub's Actions token issuer.
      Subject: `repo:academorix@298895523/academorix-legacy@1394036842:*`. Audience and extra claims: see section 4.3
      (to confirm). Save.
   3. Project `academorix-legacy` → **Access Control** → **Machine Identities** → **Add identity** → the identity above
      → the lowest role that can read secrets. Note the **Identity ID** shown.
   4. GitHub → repository → **Settings** → **Secrets and variables** → **Actions** → **Variables** → add
      `INFISICAL_IDENTITY_ID` (the id from 3), `INFISICAL_PROJECT_SLUG` (from step 2), `TURBO_TEAM`. They are not secret.
8. **Other repository variables that gate Infisical-fed jobs.** `PRODUCTION_APPROVERS`, `DEV_ENCORE_ENV`,
   `STAGING_ENCORE_ENV` (leave unset), `PROD_ENCORE_ENV` (the owner sets `production-aws` only when it exists; ACA-96).
9. **Fill values, by name.** Type each value into Infisical only: **Secrets** → environment → folder → **Add secret**
   (or edit). Use the names in section 3. Order that avoids rework:
   1. `/ci` Staging: `ENCORE_CLIENT_ID`, `ENCORE_CLIENT_SECRET` (new Encore client, section 6.1), `CLOUDFLARE_API_TOKEN`,
      `CLOUDFLARE_ACCOUNT_ID`, `HEROUI_AUTH_TOKEN`, `UNIWIND_AUTH_TOKEN`, then the desktop, video and test-persona names.
   2. `/ci` Production: the same names with production values. Leave `ENCORE_CLIENT_ID` and `ENCORE_CLIENT_SECRET`
      **empty** until `production-aws` exists. Empty is fine: the deploy skips with a notice.
   3. `/services/backend` Staging, then Production, then Development (empty is allowed).
      Run `bash packages/academorix/cli/src/core/scripts/secrets/check-secrets.sh staging` and `… prod` (names and shapes only, no values).
   4. `/infra` Production, `/apps/academorix/landing`, `/apps/academorix/mobile`, `/agents`.
   A key the CLI can't hold empty uses the placeholder `__unset__` (`deploy-frontends.sh`); never a real-looking fake.
10. **Copy to the apps** (the owner runs these, from the main checkout, after `infisical login`):
    - Encore: `bash packages/academorix/cli/src/core/scripts/secrets/sync-to-encore.sh <infisical-env> <encore-types | env=name> [NAME…]`
      (examples in section 6.1 and `apps/academorix/docs/src/internal/runbooks/cloudflare-stream-setup.md`).
    - Workers: `sync-to-worker.sh <env>` (landing), `sync-edge-secret.sh <env>` (three Workers).
    - AWS: step 11.
11. **AWS sync (`sync-secrets.sh`).** After the first production deploy of `infra-platform.yml` created the entries
    (`infra-platform.md` 4):
    ```bash
    AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy bash infra/platform/scripts/sync-secrets.sh
    AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy bash infra/platform/scripts/secrets-ready.sh me-central-1 \
      academorix/ops/production/smtp-password ecr-pullthroughcache/docker-hub
    ```
    Expected: a `set …` line per name that exists in Infisical `prod:/infra`, `skip …` for the rest, and `true` from
    `secrets-ready.sh` (it reads version counts, never values). Then **Run workflow** on `infra-platform` with
    `deploy` and `restart` ticked, and approve.
12. **Verify.**
    1. Infisical → **Integrations** → **Secret Syncs**: all five read **Synced**.
    2. GitHub: for each environment, list names and dates only:
       `gh api repos/academorix/academorix-legacy/environments/<env>/secrets --jq '.secrets[] | [.name,.updated_at]'`
       The dates match the sync time.
    3. One CI run that reads a secret: **Actions** → `backend` → **Run workflow** → `env` = `staging`. In the
       "Roll out" step you see a `rollout roll_…` line and a link, not the notice "ENCORE_CLIENT_ID / ENCORE_CLIENT_SECRET
       not set in this GitHub Environment". (A push to `main` does the same.)
    4. The OIDC path: **Actions** → `desktop-release` → **Run workflow** → channel `staging`. The step "Vault secrets (OIDC)"
       is green and logs `Exported …` notices. This workflow builds on three operating systems and publishes to the
       staging channel when the signing key is present, so run it only when a desktop build is wanted. Otherwise open the
       last desktop run and read that one step. A small read-only vault-check workflow would be cleaner (section 9).

## 6. Procedures

### 6.1 Rotate a secret (worked example: the Encore deploy client, 2026-11-21)

Order matters: create, store, sync, prove, then revoke. Never revoke first.

Facts of today's rotation: new client **"github-ci staging 2026-11-21"**, role **Deployer**. `ENCORE_CLIENT_ID` and
`ENCORE_CLIENT_SECRET` are set in `/ci` Staging, and **empty** in Development and Production. Production gets its own
client only when `production-aws` exists (ACA-96) and the owner sets repository variable `PROD_ENCORE_ENV=production-aws`.

1. **Create it in the provider.** <https://app.encore.dev> → app `academorix-xt52` → **Settings** → **OAuth Clients** →
   create a client. Name it `github-ci <environment> <date>`, role **Deployer**. Copy the id and the secret once.
2. **Put it in Infisical.** `eu.infisical.com` → `academorix-legacy` → **Secrets** → **Staging** → `/ci` → edit
   `ENCORE_CLIENT_ID` and `ENCORE_CLIENT_SECRET` → **Save**. Paste straight from the Encore page. Copy something else
   straight after so the value leaves your clipboard.
3. **Sync.** Syncs 5 (`staging`) and 2 (`desktop-staging`) carry `/ci` Staging. If auto-sync is on they run by
   themselves; otherwise open each and press **Sync now**. Both must read **Synced**. Check names and dates with the
   `gh api …/environments/staging/secrets` line from step 12.2.
4. **Re-run the deploy.** **Actions** → `backend` → **Run workflow** → `env` = `staging`, or **Re-run failed jobs** on
   the last failed run. Expect `rollout roll_…`, then progress lines, then success.
   - CI now asks Encore for a token with `grant_type=client_credentials` (ACA-2022; the coordinator's fact, **to confirm
     on `main`**: commit `f59aff565` still sends only `client_id` and `client_secret`).
   - **Encore's token endpoint answers HTTP 500 to a bad or incomplete request.** A wrong secret, a deleted client, an
     empty value and a missing `grant_type` all look the same. Do not read a 500 as "Encore is down".
5. **Revoke the old one.** Only after step 4 is green: Encore → **Settings** → **OAuth Clients** → the old client →
   delete. Run one more staging deploy to be sure.
6. **Record it.** Write the date and the client name in the Infisical secret's comment (never the value) and in the
   access list (section 7.2).

Other secrets follow the same five moves with these specifics:

- **Backend secret:** edit in `/services/backend` → `sync-to-encore.sh <env> <target> NAME` → deploy the backend
  (a new value reaches running code only after the next deploy). Tell the owner of any dependent system first (for
  example `SitesRevalidateToken` must change in the Worker too; `apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md` lists
  each rotation's side effects).
- **AWS-held value:** edit in `/infra` → `sync-secrets.sh NAME` → `infra-platform` **Run workflow** `deploy` with
  `restart` ticked → approve (`infra-platform.md` 11).
- **A value that may have leaked:** rotate at once, in this order: revoke at the provider, create a new one, store,
  sync. Then read the audit log (section 7).

### 6.2 Add a new app or environment

New app (a service with its own secrets):

1. Declare names in code with `secret("Name")` (backend) or list them in the workflow by name; an agent may do this.
2. Owner: add the names in Infisical in the right folder (`/services/backend` for Encore, `/ci` for CI, `/apps/<app>`
   for a Worker or EAS). Empty is allowed.
3. Add the names to section 3 of this file in the same PR.
4. Copy to the app with the matching script (section 5 step 10).
5. If a new GitHub Environment is needed: create it, then add a sync (section 5 step 6) and test (step 12).

New environment (for example a second production-like one):

1. Infisical **Project settings** → **Environments** → add one. Check the plan allows it (section 7).
2. Copy the folders and names; fill values.
3. Add a GitHub Environment and one sync from its `/ci`.
4. Update `vault-secrets` callers if OIDC is used (`env-slug` accepts `staging | prod` only; the action file changes).
5. Update the OIDC identity trust if the subject names the environment.

### 6.3 Add an AWS sync

AWS copies come from `sync-secrets.sh`, run by the owner. Today's map (Infisical name, region, AWS secret):

| Infisical `prod:/infra` | Region | AWS Secrets Manager |
| --- | --- | --- |
| `OPS_TUNNEL_TOKEN` | me-central-1 | `academorix/ops/production/cloudflare-tunnel-token` |
| `OPS_SMTP_PASSWORD` | me-central-1 | `academorix/ops/production/smtp-password` |
| `OPS_STAGING_TUNNEL_TOKEN` | me-central-1 | `academorix/ops/staging/cloudflare-tunnel-token` |
| `OPS_STAGING_SMTP_PASSWORD` | me-central-1 | `academorix/ops/staging/smtp-password` |
| `STATUS_TUNNEL_TOKEN` | eu-west-1 | `academorix/status/cloudflare-tunnel-token` |
| `STATUS_SMTP_PASSWORD` | eu-west-1 | `academorix/status/smtp-password` |
| `STATUS_SLACK_WEBHOOK_URL` | eu-west-1 | `academorix/status/slack-webhook-url` |
| `CI_CACHE_TUNNEL_TOKEN` | me-central-1 | `academorix/ci-cache/cloudflare-tunnel-token` |
| `DOCKERHUB_PULL_CREDENTIALS` | me-central-1 | `ecr-pullthroughcache/docker-hub` |

To add one:

1. A reviewed PR: the CDK stack creates the AWS secret with a random placeholder (version 1), and one line is added to
   `MAP` in `infra/platform/scripts/sync-secrets.sh` (`NAME|region|secret-id`). If the secret is owner-filled, the
   stack also registers it in the "secrets-ready" check so the service starts only after the second version exists.
2. After the deploy creates the entry, the owner adds the name to Infisical `prod:/infra`.
3. Owner runs `bash infra/platform/scripts/sync-secrets.sh NAME` with the KS admin profile. Values go Infisical → stdin →
   AWS and are never printed.
4. `secrets-ready.sh <region> <secret-id>` prints `true`.
5. **Run workflow** `infra-platform` → `deploy`, tick `restart`, approve. Tasks read secrets only when they start.
6. Add the row to this table and to section 3.3.

Agents never run `sync-secrets.sh`, not even with `-x`: on 2026-10-18 a trace run of a sync script set 22 secrets
(`.agents/rules/secrets.md`).

### 6.4 Offboard a person

Do all of it the same day. Record it in the access list (section 7.2).

1. **Infisical:** **Organization settings** → **Access Control** → **Members** → remove the person. Check **Project**
   members and **Identities** too. Revoke any personal access tokens or CLI sessions you can see.
2. **Work out what they could read.** On the free plan a member sees every folder of the environments they were given
   (section 7). Treat everything in those environments as exposed.
3. **Rotate, most sensitive first:** Production `/services/backend`, then Production `/ci` (Encore client, Cloudflare,
   signing keys), then `/infra`, then Staging. Use section 6.1 for each. `/agents` tokens the person used go too.
4. **Remove the person elsewhere:** GitHub organization `academorix`, Encore organization, Cloudflare, AWS (KS account),
   Expo, Apple and Google developer accounts, Sanity, Slack, Linear.
5. **Check sync states** (section 8) after the rotation. A rotation is not finished until every sync reads **Synced**.

## 7. Free plan: what we can't do, and how we compensate

The account is on Infisical's **free plan**. Fact from the console: **no custom roles**. Only the built-in roles
exist (exact names: to confirm on the role screen).

What that means:

- No role limited to one folder or one environment. An identity or member with access to an environment can probably
  read every folder in it (to confirm). The CI identity therefore could read `/services/backend`, not only `/ci`, if
  the role allows. The action asks only for `/ci`, but that is a client-side choice, not a server rule.
- No separate "deployer", "auditor" or "finance" role.
- Every person with access is effectively an admin of what they can see.

How we compensate:

1. **One admin, the owner.** Nobody else is invited to the organization. Agents and the Factory Operator never log in.
2. **A written access list in this file** (7.2), reviewed monthly and after every change.
3. **Narrow the OIDC trust** to the repository id and, where possible, to environments (section 4.3). Production values
   stay in Production only; do not copy production values to Staging for convenience.
4. **Regular audit-log export.** First of every month, and after any offboarding or suspected leak: **Organization
   settings** → **Audit Logs** → export or screenshot the month (who read, changed or synced what). If the free plan
   does not keep or offer audit logs, fall back to GitHub's organization audit log, AWS CloudTrail and Encore's activity
   page, and note the gap in section 9.
5. **Compare names and dates**, not values, between Infisical and GitHub on the same schedule (section 8).

### 7.1 To confirm on the pricing page

Do not rely on these until the owner has read <https://infisical.com/pricing> for the free plan today:

- limits on projects, environments, members, machine identities and secret syncs;
- whether audit logs exist on the free plan, and how many days they are kept;
- secret versioning and point-in-time recovery: how many versions, how long;
- secret rotation, approval workflows and access requests;
- webhooks and Slack or email notifications on sync failure;
- IP allow-listing, SSO and SCIM;
- whether the EU region is covered by the same plan terms.

### 7.2 Access list (owner keeps this current; roles, not names)

| Who | Kind | Role | Environments | Added | Last reviewed |
| --- | --- | --- | --- | --- | --- |
| Owner | person | organization admin | Development, Staging, Production | to fill | to fill |
| `github-ci-academorix` (CI identity; real name: to confirm) | machine identity (OIDC) | lowest built-in role that reads | Staging, Production (path used: `/ci`) | to fill | to fill |
| GitHub App connection on organization `academorix` | app connection | sync only | project `academorix-legacy` | 2026-11-21 (re-pointed) | to fill |
| Everyone else | none | no access | — | — | — |

## 8. Checks and alerts

### 8.1 "Failed to Sync" is an incident

On 2026-11-21 five syncs had been failing against the old repository name and nobody noticed. The deploys then
skipped silently, because every deploy step skips with a notice when its secret is missing.

- **Treat any sync that reads Failed to Sync as an incident.** Fix it the same day; tell the Head of Engineering.
- **Where to look:** project `academorix-legacy` → **Integrations** → **Secret Syncs**. All five read **Synced**.
- **When:** after every rotation, after any repository or organization change, and every Monday.
- **A second signal** that does not depend on Infisical's own screen: GitHub names and dates, per environment:
  `gh api repos/academorix/academorix-legacy/environments/<env>/secrets --jq '.secrets[] | [.name,.updated_at]'`
  (`production`, `staging`, `desktop-production`, `desktop-staging`, `mobile-production`). A date older than the last
  Infisical change means the sync did not run.
- **A deploy that skipped:** read the run for the notice "ENCORE_CLIENT_ID / ENCORE_CLIENT_SECRET not set in this GitHub
  Environment" (`backend.yml`) or "CLOUDFLARE_API_TOKEN not set in this GitHub Environment" (`frontends.yml`). In
  `uae-environment-checklist.md` this means: re-run the Infisical sync.
- An empty value in `/ci` (today: the Encore client in Development and Production) might not sync as an empty GitHub secret.
  If a sync fails right after you saved an empty value, check that first (to confirm).
- Whether Infisical can notify on a failed sync on the free plan: to confirm (7.1). Until then the Monday check is the alarm.

### 8.2 After a repository or organization move

Do this the same day. Each line is a check, not an assumption.

1. **Syncs.** Open all five; the destination repository reads `academorix/academorix-legacy`. **Sync now**; state **Synced**.
2. **GitHub App.** Installed on the new organization, with access to the repository. Re-authorise the Infisical connection if its page says so.
3. **OIDC trust.** The Infisical identity's subject still matches. The subject carries the owner and repository **ids**
   (`repo:academorix@298895523/academorix-legacy@1394036842:*`); a move to another owner changes them. If they differ,
   stop: the AWS roles also trust these ids (`uae-environment-checklist.md` step 3). Confirm the repository setting:
   `gh api repos/academorix/academorix-legacy/actions/oidc/customization/sub` lists `repo`, `context`, `job_workflow_ref`.
4. **Variables and environments.** The repository variables `INFISICAL_IDENTITY_ID`, `INFISICAL_PROJECT_SLUG`,
   `TURBO_TEAM` and the seven GitHub Environments exist in the new repository (environments and variables don't always
   move with a repository).
5. **Webhooks.** Repository **Settings** → **Webhooks** and Encore's GitHub integration (Encore → **Settings** → **Git**:
   automatic deploys stay off for `production-aws`, CI is the only path). Infisical project **Webhooks**, if any. List them;
   whether any exist is to confirm.
6. **Proof.** Run step 12 of section 5: one staging backend deploy shows a `rollout roll_…` line, and the desktop OIDC
   step is green when next used.

### 8.3 How the deploy step reports an auth failure

In `backend.yml` ("Roll out … to Encore") the token request is one `curl -fsS -X POST https://api.encore.dev/api/oauth/token`
inside `set -euo pipefail`.

- **Missing or empty client values:** the job does not reach this step. The guard prints a notice, "ENCORE_CLIENT_ID /
  ENCORE_CLIENT_SECRET not set in this GitHub Environment — backend deploy skipped", and the job still ends green.
  Check for the notice, not only the green tick.
- **Bad, revoked or incomplete credentials:** Encore's token endpoint answers **HTTP 500**. With `curl -f`, the step fails
  with curl's message `curl: (22) The requested URL returned error: 500` (read from the code, not copied from a log: to
  confirm in the first real failure). The friendlier line "Encore OAuth token request failed" appears only when the
  answer is a success without an `access_token`.
- **Since ACA-2022 the request sends `grant_type=client_credentials`.** Without it Encore also answers 500. So a 500
  has three causes to rule out in this order: the sync is stale (8.1), the client was deleted or the secret is wrong
  (6.1), the request lacks `grant_type` (the workflow, ACA-2022). Not "Encore is down".
- **Production:** `PROD_ENCORE_ENV` must be `production-aws`; any other value fails earlier with "production is production-aws only
  (ACA-2013)". With the production client still empty, a production deploy skips with the notice above.
- **Staging health:** a green rollout is not enough; the run also follows the rollout to its end, and the provider smoke
  test runs after it (`backend.yml`).

## 9. Open items and "to confirm"

Open items (decisions or work):

| # | Item | Who |
| --- | --- | --- |
| 1 | Production Encore client: create one for `production-aws`, put it in `/ci` Production, sync, set `PROD_ENCORE_ENV=production-aws` (ACA-96) | owner |
| 2 | Development values are empty (`ENCORE_CLIENT_ID`, `ENCORE_CLIENT_SECRET`, and likely others). Dev deploys skip until set and a `dev` sync exists | owner |
| 3 | GitHub Environments `dev` and `preview` have no sync (`review-loop.md` 4.4 expects one from `/ci` Development) | owner |
| 4 | Repository-level secrets (`HEROUI_AUTH_TOKEN`, `UNIWIND_AUTH_TOKEN`, `TURBO_*`, `DEMO_PASSWORD`, `EMAIL_*` used by jobs with no environment): no sync feeds them. Either add a repository-scope sync or move those jobs to an environment | owner, Head of Engineering |
| 5 | Header comments in `backend.yml`, `frontends.yml`, `release.yml`, `packages/academorix/cli/src/core/scripts/ci/README.md` still say "via OIDC"; only `desktop-release.yml` uses it | Head of Engineering |
| 6 | Add a small read-only "vault-check" workflow (OIDC read of one name) and a weekly check that lists names and dates of the five GitHub Environments and opens an issue on drift | Head of Engineering |
| 7 | Narrow the OIDC subject to named environments; consider one identity per environment | owner |
| 8 | `sync-to-eas.sh` is not on `origin/main`; move it into `packages/academorix/cli/src/core/scripts/secrets/` | Head of Engineering |
| 9 | Name drift `TURBO_TOKEN_READ` (docs) vs `TURBO_READ_TOKEN` (`ci.yml`) | Head of Engineering |
| 10 | Scope of `ENCORE_*` copies: they also land in `desktop-*` and `mobile-production` | owner |

To confirm (not proven by the repository at `f59aff565` or the owner's facts):

1. Infisical region is EU (taken from `vault-secrets/action.yml` and `HANDOVER.md`, not from the console URL today).
2. The project slug, and the CI identity's name, id count (one or two), audience, claims and actual subject.
3. Exact Infisical menu and option names for App Connections, Secret Syncs (auto-sync, overwrite, name filter), roles.
4. Whether an empty `/ci` value syncs to GitHub as empty, is skipped, or fails.
5. Whether `ACA-2022` (`grant_type=client_credentials`) is on `main`; `f59aff565` does not have it.
6. The exact error text on a bad token request (`curl: (22) … 500` is read from the code).
7. Where repository-level secrets, `dev` and `preview` environment secrets, and the `R2_DOWNLOADS_*` values come from.
8. Whether `EXPO_TOKEN`, `SANITY_DEPLOY_TOKEN` and the optional desktop signing names are set today.
9. Whether `/academorix` and `/services/backend/regions/<id>` exist.
10. Free-plan details in 7.1: limits, audit logs and retention, versioning, notifications, EU terms.
11. Built-in role names and whether they can be limited per folder on this plan.
12. Whether any webhooks exist in GitHub, Encore or Infisical.
