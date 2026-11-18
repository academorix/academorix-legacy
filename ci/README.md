# CI

The CI host is not decided yet (REMAINING-TASKS.md 13.13, 🔒). The pipeline is written as **GitHub Actions**
in `.github/workflows/`; everything a job actually does is a `pnpm` script, so porting to
GitLab CI is a translation of triggers, caching and the secret step — not of logic.

| Workflow        | Trigger                   | Does                                                                                                                                                                                                                  |
| --------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`        | PR, push to `main`        | the figentra platform gate (`figentra/platform` `gate.yml@v1`): `figentra validate` → `collect` → `plan` → verify per affected member. What each member runs is declared in its `figentra.yaml` (console, web, studio, pitch, services); previews, staging and production promotion follow from the same manifests once the platform's build/deploy workflows are published. Locally: `figentra ci` |
| `backend.yml`   | PR, push to `main`, manual | `encore test`, then the Encore Cloud staging rollout (unchanged until the platform's Wave 3)                                                                                                                         |
| `api-e2e.yml`   | see file                  | API end-to-end suite (unchanged)                                                                                                                                                                                       |
| `release.yml`   | push to `main`; manual    | push: changesets "Version Packages" PR only. Manual: EAS Build production (env `mobile-production`) → EAS Submit. Web members and the backend are not deployed here any more                                         |

The hand-written `verify.yml`, `preview.yml`, `deploy-staging.yml`, `console-a11y.yml` and `console-size-check.yml` were
replaced by the manifests (`figentra.yaml` at the root and in every app) + `policy.yaml` (a verbatim copy of the platform
policy; a manifest can never relax it).

Domains and which URL shows what: `docs/runbooks/review-loop.md` section 1; the pipeline and its gates: `docs/runbooks/ci.md`; local CI and the manual deploy: `docs/staging.md`.

Scripts in this folder: `scripts/console-bundle-budget.mjs` (`pnpm budget:console`) — gzip budget
for the console build (initial load, total tripwire, largest chunk; numbers and their history in
`scripts/console-bundle-budget.json`). Chained onto the console `build` script, so the CI `build` check
fails when the initial load goes over. Owner decision 2026-10-18 (row 3.8): the initial budget is locked
at the current size and ratchets down 5 % per console release — `pnpm version-packages` runs `--ratchet`,
so the "Version Packages" PR carries the lower budget; `--lock` after a build tightens it to the measured
size (never raises it).
`scripts/console-no-fixtures.mjs` — scans `apps/console/dist` for fixture/demo markers; chained onto the console `build` script, so every build (and the CI `build` check) fails on a hit.
`scripts/check-query-keys.mjs` — ratchet against hand-written query keys (`queryKey: [...]`, `get/setQueryData([...])`) and `newIdempotencyKey()` outside `generated/` (row 14.7); today's sites are frozen in `scripts/query-keys-baseline.json`, which may only shrink (`--write` after moving a file onto generated hooks). Part of the api, console, mobile and operator `lint`.
`scripts/check-migration-numbers.mjs` — every `migrations` folder under services/ has unique numbers (Encore refuses a duplicate for the whole app); in verify's repository checks. `scripts/check-migration-safety.mjs` — advisory, `pnpm repo:migration-safety [--base <ref>]`: one line per risky statement (drop, rename, type change, NOT NULL without default, UPDATE/DELETE, constraint or plain index on an existing table) in the migrations added or changed since the base; exit 1 only for an un-allowed DROP / RENAME (`-- migration-safety: allow <reason>` on the line above); not in CI yet.

**App-owned vs manifest-owned config.** A file the tool also reads outside CI stays in the app and the
platform only validates it: `wrangler.jsonc`, `open-next.config.ts`, `tests/e2e/playwright.config.ts`
(the `wrangler-config` check asserts the wrangler file agrees with the manifest — name, a
`compatibility_date` under a year old, routes within `cap-custom-domains`, `assets.directory` =
`build.out_dir`, no secret-looking `vars`). What only CI reads lives in the member's `figentra.yaml`:
the Lighthouse budgets under `checks.config.lighthouse` (there is no `lighthouserc.json` any more), the
axe routes under `checks.config.a11y` (`package: @academorix/e2e` — the `a11y` / `a11y-rtl` Playwright
projects in `tests/e2e/a11y/`). The gate's `size` check runs size-limit
over the console build with the total and largest-chunk budgets from `apps/console/figentra.yaml`
(`checks.config.size`); the initial-load budget stays in the script above, run by `build`.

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
3. Infisical: machine identity with **OIDC auth** trusting this repo (`repo:academorix@298895523/academorix-legacy@1394036842:*`),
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
