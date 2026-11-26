# Deploy units: a `runway.yaml` beside every unit, and one report-only collector (16 Nov 2026)

Lane `deploy-units`, branch `feat/deploy-units-2026-11-16`. Owner's ask: "create a small cloud.yaml file and place it in all
services and apps and workers and collect it in CI". **How deploys happen today does not change.** `backend.yml`,
`frontends.yml` and every deploy script are untouched; the new workflow only prints a plan and deploys nothing.

## 1. Inventory (step 1): 13 deployable units

Read from `.github/workflows/*.yml`, `ci/scripts/`, `tools/scripts/deploy-frontends.sh` and each unit's folder.

| Unit            | Folder                                                        | Kind                         | What deploys it today                                                                                    |
| --------------- | ------------------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| `backend`       | `services` (`services/encore.app`, id `academorix-xt52`)      | Encore app, ONE unit         | `backend.yml` (rollout API; Encore's own push-to-deploy is off); dev, staging, prod                       |
| `console`       | `apps/console`                                                | Cloudflare Worker, Vite      | `frontends.yml` -> `deploy-frontends.sh <env> console`; previews in `previews.yml`                        |
| `web`           | `apps/web`                                                    | Cloudflare Worker, OpenNext  | `frontends.yml` target `web`; previews                                                                    |
| `docs`          | `apps/docs`                                                   | Cloudflare Worker, OpenNext  | `frontends.yml` target `docs`                                                                             |
| `operator`      | `apps/operator`                                               | Cloudflare Worker, Vite      | `frontends.yml` target `operator`                                                                         |
| `sites`         | `apps/sites`                                                  | Cloudflare Worker, OpenNext  | `frontends.yml` target `sites` (own step; staging with `all`; prod only as `sites`)                        |
| `mobile`        | `apps/mobile`                                                 | Expo app                     | `release.yml` (manual, approval-gated, EAS build + submit); `previews.yml` (EAS Update per PR); EAS workflows |
| `desktop`       | `apps/console/src-tauri`                                      | Tauri desktop shell          | `desktop-release.yml` (tag `desktop-v*` or manual; production approval-gated)                              |
| `pitch`         | `apps/pitch`                                                  | Cloudflare Worker, static    | **nobody**: `pnpm --filter @academorix/pitch deploy` by hand                                               |
| `studio`        | `apps/studio`                                                 | Sanity Studio                | **nobody**: `sanity deploy` by hand                                                                        |
| `oversight`     | `apps/oversight`                                              | Cloudflare Worker, Vite      | **nobody**: `wrangler deploy --env demo` by hand (its README says the build lane must wire it)            |
| `video-analysis`| `workers/video-analysis` + `infra/video-analysis`             | Docker batch worker + CDK    | `video-worker.yml` (AWS OIDC; staging on push, production approval-gated)                                  |
| `infra-platform`| `infra/platform`                                              | CDK infrastructure           | `infra-platform.yml` (AWS OIDC; staging on push, production approval-gated)                                |

Not deployable (checked): every package under `packages/*`, `tests/e2e`, `ci/`, `tools/`. Nothing is published to npm. The one
production gate is `approve-production.yml` (the owner's `/approve`); the GitHub Environment reviewers are not available on this plan.

Facts the inventory found that the files below record in `notes` (none is changed here):

- `frontends.yml` has **no per-app split**: any change under the five frontend apps or `packages/**` deploys target `all`.
- `backend.yml`'s push paths include `apps/**` and `docs/**`, so a frontend change on main also runs the full Encore suite and a staging rollout.
- `pitch`, `studio`, `oversight` have no workflow; `pitch`'s manifest says "automatic from main", which is not true today.
- `ci.yml` no longer calls the figentra gate (its header says it stopped at `figentra validate`); no workflow reads any `figentra.yaml`.
  `ci/README.md` still describes the old pipeline. `services/figentra.yaml` names health `/identity/status`; the code serves `/health`.
- Secret naming drift: `SANITY_AUTH_TOKEN` (manifest) vs `SANITY_DEPLOY_TOKEN` (`ci/README.md`, `docs/staging.md`); no workflow uses either.
- No `CODEOWNERS` file exists although the manifests cite it, so the owning lane in each file is **proposed** and the owner confirms it.
- No frontend has a post-deploy health check; only `smoke:cf` under local workerd runs before a deploy.

## 2. The file (step 2): `runway.yaml`, version 1

**Name: `runway.yaml`, beside the unit** (`services/runway.yaml` for the backend, `apps/console/src-tauri/runway.yaml` for the desktop build,
`workers/video-analysis/runway.yaml` for the worker and its CDK app).

Why this name and not `deploy.yaml` or `figentra.yaml`:

- Stackra's member `runway.yaml` already is "what the member needs per environment": `secrets` (names list), `health`, `environments`.
  Reusing those three keys and that name means a later move to Stackra's root-and-member layout is a rename of fields, not a redesign.
  Only a **subset** is used (no database, queue, cron or config blocks), plus Academorix fields (`kind`, `owner`, `paths`, `build`,
  `checks`, `deploy`). It is therefore **version 1 of our own schema**, not Stackra's `version: 3`, and it says so.
  (`build-box/STANDARDIZATION.md` lists `runway.yaml` among files not to copy from Stackra; the handover for this lane asks for the reuse, so
  this is a declared difference: a reduced subset, our own schema, nothing generated from it.)
- `figentra.yaml` stays. It is a manifest for an external CLI (`@figentra/cli`) with a schema we do not own, enrols only five members,
  and is not read by any workflow today. Adding fields would risk `figentra validate`. The check **compares** the two and warns on drift.

Fields (schema: `ci/schemas/runway.schema.json`; the check validates every file against it):

| Field          | Meaning                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `version`      | `1`                                                                                                                      |
| `unit`         | unique key (`console`, `backend`, ...)                                                                                   |
| `kind`         | one of nine kinds: how it is built and shipped                                                                           |
| `owner.lane`   | owning lane (proposed; no CODEOWNERS)                                                                                    |
| `paths.own`    | the folders that ARE the unit (every deployable folder must be owned by exactly one unit)                                 |
| `paths.triggers` | globs whose change means build, check and deploy it: own folders, workspace packages it depends on, lockfile, its script |
| `build.command`| the command CI runs to build it                                                                                          |
| `checks`       | quick check commands (`pnpm --filter <pkg> <script>` entries are verified against `package.json`)                        |
| `deploy`       | `by` (`workflow` / `eas` / `manual`), `workflows`, `script`, `target`, `manual`, `fanOut`: what really deploys it today  |
| `environments` | per environment (`dev`, `preview`, `staging`, `staging-aws`, `demo`, `production`): `trigger`, `target`, `hosts`, `approval`, `region` |
| `secrets`      | NAMES only, in three buckets: `ci` (a workflow passes it), `runtime` (the running unit reads it), `manual` (a human step)  |
| `variables`    | GitHub repository variable NAMES the deploy reads                                                                         |
| `health`       | `path` that answers when it is up; `today` = what CI checks now, in words                                                 |
| `notes`        | known differences with other documents                                                                                    |

No script, no command body beyond one-line commands, and no secret value in a file. Policy stays at the root: the workflows themselves, the
environment-to-branch mapping, the single production approval (`approve-production.yml`), the runner choice.

## 3. The check (step 3): `ci/scripts/check-runway.mjs`

`node ci/scripts/check-runway.mjs [--root <dir>] [--json]` prints findings; exit 1 on any error (warnings never fail). Rules:

| Id  | Severity | Rule                                                                                                                                         |
| --- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | error    | every `runway.yaml` parses and validates against `ci/schemas/runway.schema.json`                                                             |
| R2  | error    | `unit` keys are unique                                                                                                                       |
| R3  | error    | every deployable folder (`apps/*`, `workers/*`, `infra/*`, `services` with an `encore.app`, `apps/console/src-tauri`) is listed in some unit's `paths.own`; the same folder in two units is an error; a nested folder may be owned by a deeper unit (`apps/console/src-tauri` is `desktop`, `apps/console` is `console`); every `own` folder exists |
| R4  | error    | `build.command` and `checks` of the form `pnpm --filter <pkg> <script>` name a workspace package that has that script                          |
| R5  | error    | every file in `deploy.workflows` exists; `deploy.script` exists; a `target` appears in the script's usage line and, for `frontends.yml`, in the workflow's `target` options |
| R6  | error    | `secrets.ci` names appear in one of the unit's deploy workflows or its script; `secrets.runtime` and `secrets.manual` names appear somewhere in the repo outside `runway.yaml` files (catches typos) |
| R7  | error    | for Cloudflare kinds, each `environments.*.target` (a Worker name) appears in the unit's `wrangler.jsonc`, and each hosts entry that is not `*.workers.dev` appears there too |
| R8  | error    | a `production` environment of a unit deployed by workflow or EAS has `approval: approve-production` (or `e2e-gate`) and a listed workflow calls `approve-production.yml` |
| R9  | error    | for a workflow with `on.push.paths`, every `paths.own` folder of its units is matched by one of them (a unit's change would start its workflow) |
| R10 | error    | no secret-looking value in the text (private-key header, long hex or base64 run, `sk_`/`ghp_`-style prefix, `://user:pass@`)                   |
| R11 | warning  | a sibling `figentra.yaml` disagrees: secret names, hosts, health path, kind                                                                    |
| R12 | warning  | `paths.triggers` does not contain the unit's own folders, or names no existing file                                                            |

Tests: `ci/scripts/check-runway.test.mjs` builds small fake trees in a temp directory (one passing, one per rule failing).

## 4. The collector (step 4): `ci/scripts/deploy-plan.mjs` and `.github/workflows/deploy-plan.yml`

`node ci/scripts/deploy-plan.mjs --base <rev> --head <rev> [--ref <branch>] [--event push|pull_request|workflow_dispatch] [--env <env>] [--format text|json|markdown]`

1. finds every `runway.yaml` (`git ls-files`);
2. reads the changed files between two commits (reusing `changedFiles` and `isOddPath` from `changed-files.mjs`; an odd path means "plan every unit");
3. matches them against each unit's `paths.triggers` (own glob matcher: `**`, `*`, `{a,b}`; no new dependency; `yaml` is already a root dependency);
4. prints the job list: per changed unit its `checks`, its `build`, and the deploy it WOULD be (environment chosen from the ref and event:
   `main` -> staging, `integrate/launch` -> dev, pull request -> preview where defined, `--env production` only by dispatch and gated), with
   `approval`, `target`, hosts, and **what runs today** (`deploy.workflows`);
5. prints the **difference with today** for units with `fanOut`: "today frontends.yml would deploy console, web, docs, operator, sites; this plan: console";
6. always exits 0 and deploys nothing. A change touching no unit prints "no deployable unit changed".

The workflow `deploy-plan.yml` (the ONE new workflow): triggers `pull_request` and `push` to `main` and `integrate/**`; permissions `contents: read`;
checks out with `fetch-depth: 0`; runs the check and the collector, writing both to `$GITHUB_STEP_SUMMARY`; both steps `continue-on-error: true`
(report-only); no secrets, no environment, no `workflow_dispatch` input that deploys; never calls another workflow.

## 5. Owner report (step 5)

`docs/plans/deploy-units-report-2026-11-16.md`: the units, one example file, what the collector printed for the last commits, and the exact
change that would switch the real deploys over. That switch is **high risk** (AGENTS.md rule 9): it waits for the owner's word and the `ready-to-merge` label.
