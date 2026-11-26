# Runway switches: ready for the owner's `ready-to-merge` label (17 Nov 2026, lane `deploy-units`)

Owner, 17 Nov: everything is day 1 and must be ready before the pilot (go/no-go 20 Nov, Oryx import 23 Nov). The three real deploy switches are
**prepared, never merged, pushed or deployed by this lane.** Specification they were written from: `docs/plans/runway-switches-spec-2026-11-17.md`.

## 1. The branches (each on top of the lane branch, two files each)

| Order | Branch                                      | Changes                                                                 | Document in the branch                                |
| ----- | ------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------- |
| 0     | `feat/deploy-units-2026-11-16` (the lane)    | root and unit `runway.yaml`, `tools/runway`, the rules, `last-deployed-sha`, `deploy-plan.yml`, `environment-gate-check.yml` | `docs/plans/runway-standard-*.md`, this file          |
| 1     | `feat/runway-switch-frontends-2026-11-17`    | `frontends.yml`: a `plan` job, then one leg per unit the plan reaches    | `docs/plans/runway-switch-frontends-2026-11-17.md`    |
| 2     | `feat/runway-switch-previews-2026-11-17`     | `previews.yml`: the `changes` job reads the plan for `web` and `mobile`  | `docs/plans/runway-switch-previews-2026-11-17.md`     |
| 3     | `feat/runway-switch-backend-2026-11-17`      | `backend.yml`: a `plan` job replaces the push path filter (behaviour-neutral) | `docs/plans/runway-switch-backend-2026-11-17.md`      |

**Merge order:** the lane branch first (the switches call `tools/runway` and `ci/scripts/last-deployed-sha.mjs`, which only it has), then 1, 2, 3. Each switch is its own pull
request and its own `ready-to-merge` decision. Reverting one pull request restores the old workflow; the manual scripts (`deploy-frontends.sh`, `deploy-backend.sh`, `rollback-*.sh`) were never touched.

## 2. What each merge does

1. **Frontends.** A push deploys only the units it reaches (a console-only change no longer redeploys operator, web, docs and sites). Same Environments, secrets and variables by name,
   same concurrency group, same verify wait, same guards, same approval job (one approval per run, naming what will deploy). **The merge itself redeploys all five to staging**, as any
   edit of `frontends.yml` does today (the file is in every frontend unit's triggers).
2. **Previews.** Only the `changes` job is replaced; `console` and `mobile_native` keep their old regexes, `web` and `mobile` follow the plan. The other four jobs are byte-identical (the verify script proves it).
3. **Backend.** The push path filter moves into `services/runway.yaml` `paths.extra`, one for one, so what starts the workflow is unchanged (the exception: `.oxfmtrc.jsonc` and `.oxlintrc.jsonc` are
   also in the plan, which the old filter did not list). A push the plan does not reach is a green no-op in `encore tests` and cannot roll anything out; pull requests and manual runs never depend on the plan.
   Test selection (`encore-affected.mjs`) is untouched. **The merge itself runs the full suite and a staging rollout**, as any edit of `backend.yml` does.

## 3. Safety measures built in

- **H1, the base of a push's diff is the last push that FULLY deployed**, not the previous tip (`ci/scripts/last-deployed-sha.mjs`): a run replaced by a newer pending run, or one whose web or docs
  leg failed, is made up by the next push. API trouble or no such run: the previous tip (the plan only ever widens).
- **Fail closed:** a plan that cannot compute fails the run (red), never a silent skip. An empty matrix skips the deploy job by its `if`.
- **Rule T2** (`runway check`): every file a unit reads outside its own folders is covered by its triggers; the check found and fixed the gaps the hand-written lists had. `runway shadow` compares the plan with what the real
  workflows start, and reports `plan-narrower` as the list to look at.
- **Account rule** (A1 to A6): staging and production on AWS only in `ks`; the plan prints `refused` for anything else.
- `environment-gate-check.yml` (manual only): `approve` job, then one echo job per production Environment (`production`, `mobile-production`, `desktop-production`) to prove each gate. **My interpretation: no written design of it exists.**

## 4. For the owner before labelling

Defaulted decisions I took (you may override), beyond the eleven in `runway-standard-implementation-2026-11-17.md` section 6:

- The in-run stop step also covers **operator** after a failed console (`deploy-frontends.sh` stops the same way); the specification named only web and docs.
- H1 is **on**. The alternative is "any frontend change deploys every frontend", which needs no helper and loses no work.
- Legs run in the order console, operator, web, docs, sites with `max-parallel: 1`; GitHub does not document that the include list is taken in order. The first dispatch must be read (check V8 in the frontends document); the fallback is five chained jobs.

Needed from you:

- `DEV_ENCORE_ENV` must be a **repository** variable (the plan job has no Environment); if it lives only in the `dev` Environment, dev is skipped silently.
- The Cloudflare Stream region (still open), `DEV_ENCORE_ENV` as above, and the seven hand-deploy gaps (`/work/state/train/deploy-units-gaps.md`).

Answered by the owner on 18 Nov: the AWS accounts (production and staging in KS `393764321955`; development, builds and tests in Academorix `591473336656`, the same account as Figentra, so two accounts in all) and `legacy.encore-cloud.errorAfter` (2026-11-29, before the go or no-go on Mon 30 Nov and the Oryx import, provisional for Thu 3 Dec). Production **stays behind the owner's GitHub Environment approval** (AGENTS.md rule 9), so I no longer ask for it to be removed. One consequence to know: a production run of the frontends switch has one deploy job per unit (up to four), and each job is a deployment to that Environment, so an Environment approval is asked once per job, not once per run (`approve-production.yml` stays one approval per run). Whether that is acceptable, or the production legs should be one job, is for the owner.

## 5. Not proven

Nothing here has run on GitHub (CI has not started since 15 Nov) and no test has been run by this lane: tests are written and wait for the `check` lane. Not checked offline: that GitHub skips (not fails) a matrix job whose
`if` is false, the order of legs, the exact shape of the runs API the helper reads (it falls back when it cannot parse). The first runs after each merge are the verification (V1 to V8 in each document); the rollback is one revert.
Step 6 (retiring `figentra.yaml`, the per-app scripts, path lists and `legacy:` blocks) needs each unit to have run clean after its switch, so it cannot happen before the pilot; it belongs to `repo-tidy` and the owner.
