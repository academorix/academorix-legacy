# CI fallback: deploying a locally gated commit when GitHub Actions is down

Status as of 2026-10-15 (backlog 13.12). GitHub Actions stays the gate and the normal deploy path; Encore
push-to-deploy stays off. Use this only when Actions cannot run (org billing or spending limit, `startup_failure`,
a GitHub outage). Values are never written here, only names.

## 0. Decide which path

| Situation | Path |
| --- | --- |
| Actions starts, but you want to skip the suite for a commit that already passed | A. workflow "deploy only" |
| Actions does not start at all | B. gate locally, then deploy by hand |

## A. Workflow "deploy only" (Actions works)

Actions tab → **backend** → Run workflow → branch `main`, tick **skip-tests**, `env` = `staging`. The run deploys
that branch's HEAD SHA, so first confirm that SHA already passed `pnpm ci:gate` or a green PR run.
`env: prod` waits for the `production` environment's approval.

## B. Actions is down

1. **Gate the commit locally** from a clean checkout of the exact commit (a worktree at `origin/main`, never a
   checkout with local edits):
   ```bash
   git fetch origin && git worktree add ../deploy-<sha7> <sha> && cd ../deploy-<sha7>
   pnpm ci:gate            # same `figentra ci --phase verify` as the real gate; every member
   ```
   Record the full SHA and the result. Do not deploy a commit whose gate you did not see pass.
2. **Backend (the owner clicks).** Encore Cloud → `academorix-xt52` → Environments → staging → Deploy →
   **Commit Hash** = the full SHA → tick **Skip Tests** (the gate already ran them). Force Rebuild only to re-test
   the build pipeline. A newly declared `secret()` must exist for that environment first, or provisioning fails
   with `secret key(s) not defined: <Name>`; a human sets it (`docs/runbooks/integrations-and-secrets.md`).
   "Not yet serving traffic" after about 4 minutes is a slow cold start: redeploy the same commit without rebuild.
   Read the result with the Encore MCP `rollout_get` and `rollout_logs` (`build_logs` shows only the install).
3. **Console and landing** from the same clean checkout:
   `bash tools/scripts/deploy-frontends.sh staging [console|web|all]` (details and the manual console commands:
   `docs/staging.md` → "Manual deploy (Actions down)"). Production asks you to type the commit and needs the
   owner's two-person approval.
4. **Mobile** is unaffected: EAS runs from `apps/mobile` (`docs/runbooks/mobile-release.md`).

Production follows the same steps with the `production` Encore environment, `build:prod`, and the owner's
approval. Never use `--no-verify` or skip the gate to save time.

## Smoke test (every deploy, both paths)

1. All three surfaces: `bash tools/scripts/status-check.sh staging` (prod: `prod`) prints one line each and exits 1
   on a failure. The backend probe is `GET /config/bootstrap?platform=web&version=1.0.0` answering 200 with JSON (the
   `health.http` in `services/figentra.yaml`; the same URL Better Stack watches, `docs/runbooks/incident.md`).
2. Rollout shows the new SHA as the serving revision (Encore dashboard → Deploys, or `rollout_get`).
3. Console and landing load with no console errors; Arabic/RTL toggles; sign-in works against the target API.
4. Staging only: `bash tools/scripts/seed-env.sh staging` ends with `coverage: N/N`.
5. If any step fails: `bash tools/scripts/rollback.sh <env> all --sha <previous good SHA>` (`rollback: redeploy-previous`; `docs/runbooks/incident.md` section 4) and open an issue.

## Record it

Add a row below in the same PR or a docs follow-up: date, environment, full SHA, who deployed, how the gate ran
(`ci:gate` result), smoke result, and why Actions was unavailable. When Actions is back, push one normal commit
to `main` so the pipeline's view of staging matches.

| Date | Env | SHA | By | Gate | Smoke | Reason |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-10-14 | staging | `1166b6a` | owner + Claude | local gate | health, console, landing | Actions `startup_failure` (org billing, backlog 13.14) |
