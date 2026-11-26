# Deploy units: report for the owner (16 Nov 2026, lane `deploy-units`)

Branch `feat/deploy-units-2026-11-16`. Design and inventory: `docs/plans/deploy-units-2026-11-16.md`.

**What exists now:** a `runway.yaml` beside each of the 13 deployable units, a check that compares the files with the workflows and
scripts, a collector that turns two commits into a deploy plan, and one new workflow (`deploy-plan.yml`) that prints the plan and the
check result in the job summary. **Nothing about how deploys happen has changed**: `backend.yml`, `frontends.yml`, every deploy script
and every `figentra.yaml` are untouched; the new workflow deploys nothing, uses no secret and no environment, and cannot block a merge.
No CI run was started by this lane.

## 1. The units

| Unit             | Folder                               | Deployed today by                                      | Production gate         |
| ---------------- | ------------------------------------ | ------------------------------------------------------ | ----------------------- |
| `backend`        | `services` (one Encore app)          | `backend.yml` (dev, staging, prod; rollout API)        | `/approve`              |
| `console`        | `apps/console`                       | `frontends.yml` (+ previews)                           | `/approve`              |
| `web`            | `apps/web`                           | `frontends.yml` (+ previews)                           | `/approve`              |
| `docs`           | `apps/docs`                          | `frontends.yml`                                        | `/approve`              |
| `operator`       | `apps/operator`                      | `frontends.yml`                                        | `/approve`              |
| `sites`          | `apps/sites`                         | `frontends.yml` (own step; prod only as target `sites`) | `/approve`              |
| `mobile`         | `apps/mobile`                        | `release.yml` (EAS), `previews.yml`, EAS workflows     | `/approve` + e2e gate   |
| `desktop`        | `apps/console/src-tauri`             | `desktop-release.yml`                                  | `/approve`              |
| `video-analysis` | `workers/video-analysis` + `infra/video-analysis` | `video-worker.yml`                        | `/approve`              |
| `infra-platform` | `infra/platform`                     | `infra-platform.yml`                                   | `/approve`              |
| `pitch`          | `apps/pitch`                         | **nothing**: a human runs `pnpm --filter @academorix/pitch deploy` | none                    |
| `studio`         | `apps/studio`                        | **nothing**: a human runs `sanity deploy`              | none                    |
| `oversight`      | `apps/oversight`                     | **nothing**: a human runs `wrangler deploy --env demo` | none                    |

The handover named 11; `apps/oversight` and `infra/platform` were found as well, and `infra/video-analysis` ships with the video worker.

## 2. One example file (`apps/console/runway.yaml`, shortened)

```yaml
version: 1
unit: console
kind: cloudflare-worker-vite
owner: { lane: console-revamp } # proposed: no CODEOWNERS file exists
paths:
  own: [apps/console]
  triggers: [apps/console/**, packages/academorix/api/**, ..., pnpm-lock.yaml, tools/scripts/deploy-frontends.sh]
build: { command: pnpm --filter @academorix/console build }
checks: [pnpm --filter @academorix/console typecheck, ..., pnpm --filter @academorix/console test]
deploy: { by: workflow, workflows: [frontends.yml, previews.yml], script: tools/scripts/deploy-frontends.sh, target: console, fanOut: true }
environments:
  staging: { trigger: push to main ..., target: academorix-console-staging, hosts: [staging.console.academorix.com], approval: none }
  production: { trigger: workflow_dispatch env=prod on main only, target: academorix-console, hosts: [app.academorix.com, ...], approval: approve-production }
secrets: { ci: [CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, ...], runtime: [EDGE_WORKER_SHARED_SECRET] } # names only
health: { path: /, today: none after a deploy ... }
```

Why `runway.yaml`: Stackra's member file of that name already is "what the member needs per environment" (`secrets`, `health`,
`environments`); a later move to Stackra's layout is a field rename. Only that subset plus our own fields is used, under our own schema
(version 1, `ci/schemas/runway.schema.json`). `figentra.yaml` stays as it is: no workflow reads it any more, so the two cannot conflict, and
the check warns when they disagree. One declared difference: `build-box/STANDARDIZATION.md` lists `runway.yaml` among the files not to copy from
Stackra; this lane's handover asked for the reuse, so it is a reduced subset, not a copy.

## 3. What the checks found (the repository already disagrees with itself)

`node ci/scripts/check-runway.mjs`: **0 errors, 3 warnings, 13 files.** The warnings are real drift in `figentra.yaml`, and none is changed here:

- `apps/console` and `apps/web` manifests list `SENTRY_AUTH_TOKEN`; no workflow passes it.
- `services/figentra.yaml` says the health path is `/identity/status`; no code serves it, the real one is `/health`.

Facts the files record in `notes` that you may want to act on (details in the design doc, section 1):

1. `frontends.yml` has no per-app split: a change under any of the five frontend apps or `packages/**` deploys all five.
2. `backend.yml` also runs on `apps/**` and `docs/**`, so every frontend change on `main` runs the full Encore suite and a staging rollout.
3. `pitch`, `studio` and `oversight` have no workflow; `pitch`'s manifest says "automatic from main", which is not true.
4. No `CODEOWNERS` file exists, so the owning lane in every file is my proposal (backend, docs, operator, video-analysis, infra-platform: `build-lane`;
   console, desktop: `console-revamp`; web, studio, pitch: `landing`; sites: `sites-builder`; mobile: `mobile-revamp`; oversight: `oversight`). Please confirm or correct.
5. `ci/README.md` still describes an older pipeline (the figentra gate, three workflows); 28 such disagreements were found in the inventory.
6. No frontend has a post-deploy health check today; only `smoke:cf` under local workerd runs before a deploy.

## 4. What the collector printed

Four recent commits, planned as if each had landed on `main` (`deploy-plan.mjs --base <sha>^ --head <sha> --ref main --event push`).
"Today" is what `frontends.yml` would really do.

| Commit | Units the plan reaches (staging) | Fan-out line |
| ------ | -------------------------------- | ------------ |
| `53b2b9316` backend workflow tweak (1 file) | `backend` -> Encore env `staging` | none: only a backend file |
| `19928e6ae` oversight officials (shared locale files + `apps/oversight`) | `console`, `operator` -> staging Workers; `oversight` has no staging environment; `desktop` and `mobile` are not started by a push, so checks only | today `frontends.yml` would deploy console, docs, operator, sites, web; this plan: console, operator |
| `56a7770ba` web product family (69 files in `apps/web`, 1 in `apps/studio`) | `web` -> `academorix-web-staging`; `studio` has no staging environment (manual) | today: all five; this plan: web |
| `bc624bc6b` `@types/node` 24 + client regeneration (touches the lockfile and shared packages) | every unit with a staging environment (backend, console, docs, infra-platform, operator, sites, video-analysis, web) | the same as today |

The plan for a pull request shows previews only for the units that have one (`backend`, `console`, `mobile`, `web`). A change that touches no unit
prints "no deployable unit changed". Full outputs for the five commits: scratchpad `plan-<sha>.txt` of this session (not committed).

## 5. The exact change that would switch the real deploys over (not made: high risk, AGENTS.md rule 9)

This needs your word and the `ready-to-merge` label, because it changes `frontends.yml` / `backend.yml`. Suggested order, each its own pull request:

1. **Frontends first** (the biggest effect: a console-only change would deploy `console` only, today it deploys five).
   - `deploy-plan.mjs` gets two small flags: `--script <path>` (only units with that `deploy.script`) and an output named `frontends` (JSON list of their `deploy.target`).
   - `frontends.yml`: add a `plan` job (the same steps as `deploy-plan.yml`); `deploy` gets `needs: [plan, approve-production]`, `strategy: { max-parallel: 1, matrix: { target: ${{ fromJSON(needs.plan.outputs.frontends) }} } }`,
     `if: needs.plan.outputs.frontends != '[]'` (an empty matrix fails), and its build step runs `deploy-frontends.sh "$SCRIPT_ENV" "${{ matrix.target }}"`. The script is not changed: it already takes one target.
   - remove `on.push.paths` (the plan decides); keep `workflow_dispatch` and its `target` input, the approval job, the environments and the `sites` step as they are.
   - **Precondition:** each unit's `paths.triggers` must be complete, or a unit silently stops redeploying when a package it uses changes. The current files list the full workspace
     dependency closure, but the check does not verify that yet: add the rule "triggers cover the workspace dependency closure" before the switch.
2. **`previews.yml`**: replace its `changes` regex with the plan's unit list.
3. **Backend last.** `backend.yml` runs on more than the backend is built from (Encore tests read catalogs, locales and fixtures under `apps/`, `docs/`, `tools/`, `tests/`).
   Either those globs go into `services/runway.yaml` `paths.triggers`, or `backend.yml` keeps its own filter and test selection (`ci/scripts/encore-affected.mjs`) and only the rollout job reads the plan.
4. **`pitch`, `studio`, `oversight`** stay manual until you decide to wire them (oversight's README asks the build lane to). Their files already say how they are deployed.

## 6. What is not proven yet

- `deploy-plan.yml` has never run on GitHub (CI has not started since 15 Nov). Its install step is `pnpm install --frozen-lockfile --filter . --ignore-scripts` (root project only, so the
  licensed HeroUI / Uniwind installers need no token); it is unconfirmed on a runner. Both steps are `continue-on-error`, so a failure only shows in the summary.
- The check and the collector have their own tests (54 cases) and the independent `check` lane review is the one review of this work.
