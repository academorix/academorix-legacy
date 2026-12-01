# CI

The pipeline is written as **GitHub Actions** in `.github/workflows/`; everything a job actually does is a
`pnpm` script, so porting to GitLab CI would be a translation of triggers, caching and the secret step, not
of logic (the table at the end).

Where things are described (one home each):

- The pipeline, its gates, deploys and the production approval: `apps/academorix/help/src/internal/runbooks/ci.md`.
- The check scripts in this folder (`scripts/`), their budgets and where each check's config lives:
  `apps/academorix/help/src/internal/runbooks/ci.md` section 8 (section 7 there is the one automatic retry of a machine fault).
- Domains and which URL shows what: `apps/academorix/help/src/internal/runbooks/review-loop.md` section 1.
- Local CI, the manual deploy, the one-time owner setup and the secret names: `apps/academorix/help/src/internal/runbooks/staging.md`.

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
| `changesets/action` (Version Packages PR)          | a job running `pnpm academorix release version` and pushing a branch + `glab mr create` with a project access token from the vault                                                                                                                                                                                 |
| `actions/github-script` PR comment                 | `glab mr note` (or the Notes API) with the preview URLs                                                                                                                                                                                                                                                  |
| `expo/expo-github-action`                          | `npx eas-cli@latest …` with `EXPO_TOKEN` in the job env                                                                                                                                                                                                                                                  |
| `pnpm audit` / `expo-doctor` jobs                  | unchanged commands; `allow_failure: false`                                                                                                                                                                                                                                                               |

Keep the same stages (`verify` → `preview` → `release`) and the same presence guards
(`[ -n "$CLOUDFLARE_API_TOKEN" ] || exit 0`). Once GitLab is chosen, delete `.github/` in the
same change so there is one pipeline, not two.
