# CI

The CI host is not decided yet (docs/STATUS.md §6, 🔒). The pipeline is written as **GitHub Actions**
in `.github/workflows/`; everything a job actually does is a `pnpm` script, so porting to
GitLab CI is a translation of triggers, caching and the secret step — not of logic.

| Workflow             | Trigger                              | Does                                                                                                                                                                                                     |
| -------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verify.yml`         | PR, push to `main`                   | format, lint, typecheck, tests, build, boundaries, console budget, changeset status; audit; `expo-doctor`; `gen:client:check`                                                                            |
| `preview.yml`        | PR                                   | landing (OpenNext) + console built with the **staging** env and uploaded as preview versions (`pr-<n>`) of `academorix-web-staging` / `academorix-console-staging`; EAS Update → `preview`; one sticky PR comment |
| `deploy-staging.yml` | `Verify` succeeded on `main`, manual | deploys landing → `academorix-web-staging` (staging.academorix.com), console → `academorix-console-staging` (staging.console.academorix.com), Studio (only with `SANITY_DEPLOY_TOKEN`). Not the backend — Encore's GitHub integration deploys that |
| `release.yml`        | push to `main`; manual               | push: changesets "Version Packages" PR only. Manual (`workflow_dispatch`, on `main`): production landing, console, Studio (env `production`, required reviewer); optional EAS Build production (env `mobile-production`) → EAS Submit. Backend promotion stays manual in Encore |

Domains and the full pipeline picture: `docs/staging.md`.

Scripts in this folder: `scripts/console-bundle-budget.mjs` (`pnpm budget:console`) — gzip budget
for the console build, set at measured size + 10% on 2026-09-28.

## Secrets

Referenced by **name only**: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `EXPO_TOKEN`,
`SANITY_DEPLOY_TOKEN`, `TURBO_TOKEN`. Values live in the Infisical vault folder `/ci`
(`staging` for PR and staging-deploy jobs, `prod` for release jobs) and reach the job through **OIDC**
(`.github/actions/vault-secrets`). A human sets every value. Nothing is stored as a CI
secret/variable; the only repository **variables** are non-secret ids:
`INFISICAL_IDENTITY_ID`, `INFISICAL_PROJECT_SLUG`, `TURBO_TEAM`.

Every deploy step checks its secret is present and skips (with a notice) otherwise, so the
workflows are green before the vault is wired. Store credentials for EAS Submit (App Store
Connect API key, Play service account) are uploaded to EAS by a human, not kept in CI.

## One-time setup (a human)

1. Encore GitHub integration: root `services`, `main` → staging (backend staging deploys are Encore's, not Actions').
2. Cloudflare API token from the `Academorix` account (Workers + DNS edit) and `CLOUDFLARE_ACCOUNT_ID`
   into Infisical `/ci` (`staging` and `prod`). The Workers (`academorix-web`, `academorix-web-staging`,
   `academorix-console`, `academorix-console-staging`) are created by the first deploy.
3. Infisical: machine identity with **OIDC auth** trusting this repo (`repo:academorix/academorix:*`),
   read access to `/ci`; set the repo variables `INFISICAL_IDENTITY_ID`, `INFISICAL_PROJECT_SLUG` (and `TURBO_TEAM`).
4. GitHub environments: `production` (**required reviewer** — gates every production deploy) and
   `mobile-production` (**required reviewers** — the EAS Build approval gate). `staging` needs none.
5. Expo: `eas init` in `apps/mobile` (adds `extra.eas.projectId`), `eas update:configure`
   (adds `updates.url` + `runtimeVersion` to `app.json`), `eas credentials`.
6. Turbo remote cache: `TURBO_TOKEN` in the vault, `TURBO_TEAM` as a variable.

## Porting to GitLab CI

| GitHub Actions                                     | GitLab CI                                                                                                                                                                                                                                                                                                |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `on: pull_request`                                 | `rules: - if: $CI_PIPELINE_SOURCE == "merge_request_event"`                                                                                                                                                                                                                                              |
| `on: push: branches: [main]`                       | `rules: - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH`                                                                                                                                                                                                                                                   |
| `concurrency` / `cancel-in-progress`               | `interruptible: true` + `workflow: auto_cancel`                                                                                                                                                                                                                                                          |
| `.github/actions/setup` (pnpm + Node 24 + install) | a hidden `.setup` job with `image: node:24`, `corepack enable`, `pnpm install --frozen-lockfile`; `extends: .setup`                                                                                                                                                                                      |
| `actions/setup-node` pnpm cache                    | `cache: key: files: [pnpm-lock.yaml]`, `paths: [.pnpm-store]` + `pnpm config set store-dir .pnpm-store`                                                                                                                                                                                                  |
| `actions/cache` for `.turbo/cache`                 | a second `cache:` entry on `.turbo/cache` (key `turbo-$CI_COMMIT_REF_SLUG`, fallback `turbo-main`)                                                                                                                                                                                                       |
| `TURBO_SCM_BASE` (`--affected`)                    | `TURBO_SCM_BASE: origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME`; `GIT_DEPTH: 0`                                                                                                                                                                                                                            |
| `permissions: id-token: write` + Infisical action  | `id_tokens: INFISICAL_ID_TOKEN: aud: <infisical-url>` then `infisical login --method=oidc-auth --machine-identity-id=$INFISICAL_IDENTITY_ID --jwt=$INFISICAL_ID_TOKEN` and `infisical run --path=/ci --env=prod -- <cmd>` (or `infisical export --format=dotenv-export` into the job env, never printed) |
| `environment: production` (+ reviewers)            | `environment: production` + a protected environment with approvals; `when: manual` for the EAS build job                                                                                                                                                                                                 |
| `changesets/action` (Version Packages PR)          | a job running `pnpm version-packages` and pushing a branch + `glab mr create` with a project access token from the vault                                                                                                                                                                                 |
| `actions/github-script` PR comment                 | `glab mr note` (or the Notes API) with the preview URLs                                                                                                                                                                                                                                                  |
| `expo/expo-github-action`                          | `npx eas-cli@latest …` with `EXPO_TOKEN` in the job env                                                                                                                                                                                                                                                  |
| `pnpm audit` / `expo-doctor` jobs                  | unchanged commands; `allow_failure: false`                                                                                                                                                                                                                                                               |

Keep the same stages (`verify` → `preview` → `release`) and the same presence guards
(`[ -n "$CLOUDFLARE_API_TOKEN" ] || exit 0`). Once GitLab is chosen, delete `.github/` in the
same change so there is one pipeline, not two.
