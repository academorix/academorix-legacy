# CI: what runs where, and why

Status as of 2026-12-01 (CI trim t5). **GitHub is for deploying and distribution; all testing is done on our
servers** (owner, 1 Dec 2026, via the CTO; FIG-88). No test, lint, typecheck or scan runs on a GitHub-hosted runner.
The build box tests every change (box-green: the Encore suite; the box gate checks: everything `verify` and the scans
did), and every deploy or release job on GitHub needs the box's verdict on the exact commit it ships: the commit
status **`box-gate/green`** (§0). Values are never written here, only names. When Actions itself is down, see
`ci-fallback.md`. The human gate in front of production is the last section, "Production approval".

**What GitHub enforces (since 1 Dec 2026).** The organization is on GitHub Team, so rulesets are enforced:
- The ruleset named "main" (id 27145495) targets the **default branch, which is `development`**, not `main`. It
  requires **verify** and **encore tests** there.
- After t5 neither check runs on a pull request any more (both run by hand only, on our self-hosted runners). The
  owner added a **Repository-admin bypass for pull requests only** on 1 Dec, so pull requests into `development` land
  through that bypass once the box gates are green. **Decision (CTO, 1 Dec):** the ruleset stays as it is; pull
  requests into `development` keep landing through the owner's Repository-admin bypass. See "Required checks after
  t5" in §0.
- `main` has **no required reviewers**: that needs GitHub Enterprise for a private repository.
- **Production** is protected by other means: the box gate on the exact commit, Encore manual deploys, the box
  approvers file, and pull requests into `main` that only the owner merges.

No agent edits a ruleset. Nobody pushes to `main` directly, and nobody force-pushes it.

## 0. Which workflow runs when (CI trim t1–t5, owner 1 Dec 2026, FIG-88)

GitHub Actions minutes are billed (2,661 of 3,000 used on 1 Dec, mostly the backend's 9 Encore shards, e2e, seed
coverage and backend memory on every push and pull request). t1–t4 moved the heavy suites off pull requests and put
e2e on our runners; **t5** applies the owner's rule to every workflow in `.github/workflows`. What stays on GitHub:

- **deploy jobs** (dev, staging, production): `backend.yml` `deploy`, `frontends.yml` `deploy` and `edge`,
  `infra-platform.yml` `deploy-staging` / `deploy-production`;
- **release and distribution**: `release.yml` (changesets versions, the EAS store build), `desktop-release.yml`
  (desktop builds, signing, publishing);
- **cheap guards that run no test**: the production region guard, `approve-production`, `environment-gate-check`,
  `deploy-plan` (change detection), the box gate (`box-gate.yml`), `machine-fault-retry`, the staging secrets
  presence check (`secrets-doctor.yml` `staging`), the infra drift plans (by hand).

Every test workflow keeps a run by hand (`workflow_dispatch`) on **our self-hosted runners only**
(`vars.CI_TEST_RUNNER || vars.CI_RUNNER`, no GitHub-hosted fallback: with neither variable set the job fails at
start). Nothing heavy runs on a pull request: only `deploy-plan` (change detection, pull requests into `main` and
`integrate/**`) and the clean-up of `previews` when a pull request closes. Renovate / Dependabot pull requests
therefore start no test job at all. `packages/academorix/cli/__tests__/ci/github-deploy-only.test.mjs` parses every
workflow and pins all of this; `pr-trigger-branches.test.mjs` pins the triggers.

**The box gate (t5).** Every deploy and release job `needs:` a job `box-gate` that calls `.github/workflows/box-gate.yml`
with the SHA it ships (a rollback's `sha`, else `github.sha`). That job (about 10 seconds, no secret, the run's
`GITHUB_TOKEN` with `statuses: read`) runs `packages/academorix/cli/src/core/scripts/ci/box-gate-status.script.mjs`:
the newest commit status **`box-gate/green`** on that SHA must be `success`, else the deploy does not start and the
run says why. It re-tests nothing. Once the status is there, re-run the run's failed jobs
(`gh run rerun <run id> --failed`): only the guard and the deploy it held run again. No workflow holds
`statuses: write`, so no run can post its own pass. The repository variable `BOX_GATE_POSTERS` (optional; Lukas
sets it to the relay's login) limits who may post it.

**Who posts `box-gate/green` (the relay pattern, no new credential).** Box 1's own GitHub login cannot post a commit
status (404 on the repository, Lukas 1 Dec), so the box never calls GitHub:

1. the box gate runs on a commit: box-green (the Encore suite) and
   `packages/academorix/cli/src/core/scripts/box/box-gate-checks.sh <worktree>` (the BASE's copy, as the secret scan
   runs the base's `full-checks.sh`), which records `/work/state/box-gate/checks/<sha>.log` ending `RESULT pass` or
   `RESULT fail` (**Lukas step:** call it, then `box-gate-verdict` below, from the train gate after box-green; the
   train-gate scripts live on the box, outside this repository, so t5 adds the two tools and does not wire them);
2. `packages/academorix/cli/src/core/scripts/box/box-gate-verdict <sha> success|failure "<description>" [<label>]`
   appends one line to `/work/state/box-gate-status.tsv` (the four columns of `box-green-status.tsv`). It refuses
   `success` unless box-green passed on that exact SHA (`box-green-status.tsv`'s newest verdict, else
   `box-green.log`'s `<sha> DONE`, the rule `academorix-deploy` uses, line 174) **and** the checks record says
   `RESULT pass`;
3. the relay on Lukas's Mac, which already posts `box-green` from `box-green-status.tsv`, posts each new line of
   `box-gate-status.tsv` as the commit status `box-gate/green` (**Lukas step:** add that file and context to the
   relay). A box account with status-write access instead is the owner's choice and is not needed.

A push to `main` usually reaches GitHub before the box has judged the merge commit, so the first deploy run stops at
the box gate; a staging run is re-run once the status is posted (production: a new run, never a re-run). A rollback target needs `box-gate/green` too: for a commit from
before t5, the box writes the verdict after checking its box-green record, and the relay posts it.

| Workflow | When it runs (after t5) | Where its tests run | Why it is on GitHub |
| --- | --- | --- | --- |
| `backend` | push to `main` (staging), `integrate/launch` (dev); by hand (staging, staging-aws, dev, prod; rollback `sha`). **No pull request, no push to `development`** | box-green on box 1 (the Encore suite); by hand `run-tests=true` runs the full suite on our runners as **encore tests**, never waited for | deploy (after `box-gate`) |
| `frontends` | push to `main`, `integrate/launch` touching a frontend; by hand | the box gate checks (`verify`; the edge's host table tests: step `edge`) | deploy (`deploy`, `edge` after `box-gate`) |
| `infra-platform` | by hand: `deploy`, `drift`, `test` (push to `main` paused until ACA-96) | the box gate checks, step `infra-platform`; `action=test` on our runners | deploy (after `box-gate`), drift plan |
| `release` | push to `main` (changesets); by hand (`mobile`: EAS build + submit) | — | release; the store build needs `box-gate` |
| `desktop-release` | tag `desktop-v*`; by hand | — | distribution: builds, signs, publishes after `box-gate` |
| `box-gate` | called by every deploy / release job | — | guard |
| `approve-production` | called by every production job | — | guard (the owner's `/approve`) |
| `environment-gate-check` | by hand | — | guard (checks the production Environments) |
| `deploy-plan` | pull request and push into `main` or `integrate/**` | — | guard: which deploy units a change reaches |
| `machine-fault-retry` | after a failed `ci` / `backend` / `e2e` run: attempt 1 decides, attempt 2 only logs, attempt 3+ never starts | — | one retry of a machine fault per run (§7) |
| `previews` | a pull request into `main` / `integrate/**` **closes** (clean-up only) | — | removes the EAS branch and closes the comment; no preview builds (retired 27 Nov) |
| `content-import`, `seed-staging` | by hand | — | content and demo data into staging / production (no code) |
| `secrets-doctor` | nightly; by hand. **No push** | box gate checks, step `secrets` (the `manifest` job; on our runners by hand) | the `staging` job: presence of staging's secrets (a guard; it holds the staging credential, so hosted) |
| `ci` (**verify**) | **by hand only**, our runners | box gate checks, step `verify` (+ train-gates' backend typecheck) | a run by hand can still report **verify** on a commit |
| `e2e` | by hand; once a week on `development` (Sunday 02:37 UTC). Our runners only (t4 + t5) | our self-hosted runners | the Playwright suites. Lukas dispatches `e2e` once on the pull request's head of every pull request into `main` before the owner merges (`gh workflow run e2e.yml --ref <head branch>`) |
| `api-e2e`, `backend memory`, `seed coverage`, `full-checks`, `update snapshots` | by hand, our runners only | our self-hosted runners (Encore and browser suites: no box script yet) | long suites the box gate does not run on every change |
| `security-scans` | nightly; by hand, our runners only. **No pull request, no push** | box gate checks, step `security` (OSV-Scanner, actionlint blocking, zizmor report) | a nightly scan of the default branch |
| `secrets-all-refs` | nightly; by hand, our runners only | `full-checks.sh secrets` per train (gitleaks, canary first) | gitleaks over every ref |
| `plumbing-tests` | by hand, our runners only. **No pull request** | box gate checks, step `plumbing` | the CI plumbing's stub tests |
| `video-worker-tests` | by hand, our runners only. **No pull request, no push** | box gate checks, step `video-worker` (when the worker changed) | the worker's CPU pytest |
| `desktop-e2e` | by hand, the Linux row only, our runners | our self-hosted runners | macOS / Windows rows off: no self-hosted Mac or Windows runner yet |
| `mobile-e2e` | by hand; **both jobs off** (`if: false`) | none yet (needs a Mac runner, and the Android job holds vault secrets, which never go to a self-hosted runner, ACA-2148) | kept for when it has a home |
| `browser-run`, `landing-touch-targets`, `ui-measure`, `sites-smoke`, `measure-hosted` | nightly / by hand / their `measure/*` branch, our runners only (measure-hosted: its self-hosted row only) | our self-hosted runners | report-first measurements |
| `infra-gcp`, `infra-gcp-vision` | **disabled** (ADR 0088, GCP → AWS): by hand only, and their `test` jobs (`if: false`) and the image push hold back every apply | — | the files stay for the move's export and teardown |

**Every job t5 took off GitHub-hosted runners, and where it runs now.**

| Removed from GitHub-hosted | Now runs |
| --- | --- |
| `ci` `verify` (format, lint, typecheck, build, repository checks, test layout, structure, write permissions, locale ratchet, AI red-team, unit tests) | box gate checks, step `verify` (`packages/academorix/cli/src/core/scripts/box/box-gate-checks.sh:79`); the backend typecheck in train-gates (Lukas's `train-gates.sh`); by hand on our runners |
| `ci` `hosted-production-path` | removed: the deploys themselves run hosted (ACA-2115) and show a break in their own run |
| `ci` `runner-tools` | by hand, our runners |
| `backend` `changes` / `encore test (n/9)` / `encore tests` | box-green (the Encore suite on box 1); by hand `run-tests=true` on our runners (every shard: `ENCORE_SELF_HOSTED_ONLY`) |
| `frontends` `edge` "Host table tests" | box gate checks, step `edge` (`box-gate-checks.sh:120`) |
| `security-scans` `dependencies`, `workflows` | box gate checks, step `security` (`box-gate-checks.sh:91`); nightly on our runners |
| `secrets-all-refs` `scan` | `full-checks.sh secrets` on every train (`packages/academorix/cli/src/core/scripts/ci/full-checks.sh:139`); nightly on our runners |
| `secrets-doctor` `manifest` | box gate checks, step `secrets` (`box-gate-checks.sh:108`); nightly on our runners |
| `plumbing-tests` `plumbing` | box gate checks, step `plumbing` (`box-gate-checks.sh:100`) |
| `video-worker-tests` `test` | box gate checks, step `video-worker` (`box-gate-checks.sh:112`) |
| `infra-platform` `test` | box gate checks, step `infra-platform` (`box-gate-checks.sh:116`); `action=test` on our runners |
| `full-checks` `checks`, `secrets`, `pilot` | box-green runs `full-checks.sh` on every train (`full-checks.sh:61`, `:139`, `:179`); by hand on our runners |
| `e2e` (t4's `runner=hosted` option) | our runners only |
| `seed coverage`, `backend memory`, `api-e2e`, `update snapshots`, `browser-run`, `landing-touch-targets`, `ui-measure`, `sites-smoke` | by hand (or their measure branch / nightly) on our runners only |
| `measure-hosted` rows `run-4core`, `standard` | removed (it keeps its self-hosted row) |
| `desktop-e2e` macOS and Windows rows | off until a self-hosted Mac / Windows runner exists; the Linux row by hand on our runners |
| `mobile-e2e` `journeys` (macOS) and `device-qa-android` | off (`if: false`): no self-hosted Mac, and the Android job's vault secrets never go to a self-hosted runner |
| `infra-gcp` / `infra-gcp-vision` `test` (and through it every apply), `images-staging` | off (ADR 0088) |

**Hosted minutes per event after t5** (estimate; hosted Linux minutes, a job bills at least 1 minute; the full
table is in FIG-88's digest): a pull request into `development` **0**; a Renovate / Dependabot pull request **0**
(about 1–2 for `deploy-plan` when it targets `main`); a pull request into `main` about **2** (`deploy-plan`); a push to
`development` **0**; a push to `main` about **40–50**, all deploy and release (two box gates, the backend rollout,
the frontends build and deploy, the edge, changesets, `deploy-plan`); a push to `integrate/launch` about 30
(dev deploys); a tag `desktop-v*` the desktop builds as before plus 1; the schedules about **2 a day** (the staging
secrets presence check); everything by hand on our runners **0**. Per event, this land and after the deploy runner switch: the table at the end of "The deploy runner" below (t5c).

**Required checks after t5 (the ruleset facts).** The repository ruleset named **"main"** (id `27145495`)
targets `~DEFAULT_BRANCH`, and the default branch is **`development`**, not `main`. It requires **verify** and
**encore tests** on `development`. On 1 Dec the owner added a **Repository admin bypass (pull requests only)** to
it. After t5:

- **Neither required check runs on a pull request any more** (both run by hand only, on our runners). A pull request
  into `development` lands only through the admin bypass, after the box gates (box-green on the head, Mergify's
  queue). **Decision (CTO, 1 Dec): the ruleset is not changed; pull requests into `development` keep landing through
  the owner's Repository-admin bypass** once the box has posted `box-gate/green` for the head. No agent edits the
  ruleset.
- **Pull requests into `main`** are not covered by that ruleset (it targets `development`), so nothing GitHub-side
  blocks their merge; only the owner merges them. Before he does, Lukas confirms box-green on the head and dispatches
  `e2e` once on it (above). The staging deploy that follows the merge waits for `box-gate/green` on the merge commit.
- `box-green` (Mergify's only condition, `.mergify.yml`) is unchanged.

### The deploy runner `acx-deploy` (t5c, CTO security ruling + land order option 3, 1 Dec 2026)

**Today (this land): every deploy still runs on `ubuntu-latest`.** What t5c adds is the switch point. Every deploy
job says `runs-on: ${{ needs.box-gate.outputs.deploy-runner }}`, and that output is ONE line in
`.github/workflows/box-gate.yml` (job `box-gate`, `outputs.deploy-runner`). It has two states only:

- `ubuntu-latest`: GitHub-hosted, as before t5c (this land);
- `acx-deploy`: the dedicated, ephemeral deploy runner on box 2 (below). **The switch is a separate one-line pull
  request** (the line, plus `DEPLOY_RUNNER_TODAY` in `deploy-runner.script.mjs`, which pins the state that is live).
  It lands only after the owner has registered the runner and a dry dispatch shows the runner picks up a job.

The jobs on the line: `backend.yml` `deploy` (the Encore rollout, `skip_tests`), `frontends.yml` `deploy` (build and
Cloudflare deploy) and `edge`, `infra-platform.yml` `deploy-staging` and `deploy-production`, `release.yml`
`mobile-build` (EAS build and submit), and `desktop-release.yml` `publish` (the R2 upload). After the switch,
GitHub-hosted runners remain only for:

- the desktop builds (`desktop-release.yml` `build`: macOS and Windows signing on `desktop-v*` tags; its Linux row
  too, until a later change moves it);
- the cheap guards that hold no deploy secret: `box-gate`, the production region guard, `approve-production`,
  `deploy-plan`, `environment-gate-check`;
- the staging secrets presence check (`secrets-doctor.yml` `staging`), the infra drift plan, `content-import`,
  `seed-staging`, and changesets `version` when `CI_RUNNER` is unset.

**The help centre deploy (t5d, ACA-2696).** `frontends.yml` `deploy` also builds the help centre (target `docs`, and
`all`). Its checkout takes the whole history (`fetch-depth: 0`): the help centre's review gate proves each excused
page on main's history (`apps/academorix/docs/src/functions/publish-excused.json`, CTO ruling 29 Nov 2026). This land
does that on `ubuntu-latest`. The `acx-deploy` switch pull request moves the docs deploy with the other deploys (it is
the same job) and keeps `fetch-depth: 0`; the ephemeral runner wipes its workspace, so every deploy clones the full
history there too. `deploy-runner.test.mjs` pins the checkout.

**Security rules (binding; `packages/academorix/cli/__tests__/ci/deploy-runner.test.mjs` pins them):**

1. Only a deploy job may target `acx-deploy`. No test, e2e, scan, lint, pull-request or Dependabot job ever does: not
   by label, not by runner group, not by matrix value, not through the line. Never set a runner variable
   (`CI_RUNNER`, `CI_TEST_RUNNER`, …) to `acx-deploy`.
2. Every job on the line needs `box-gate` directly (the box's verdict on the exact SHA, t5). It binds a GitHub
   Environment: `dev`, `staging`, `production`, `mobile-production`, `desktop-staging` or `desktop-production`.
3. Deploy secrets come only from GitHub Environments, so only a job bound to one gets them. Production keeps the
   owner's approval (`approve-production`, "Production approval" below).
4. No workflow holding a deploy job listens to `pull_request`, `pull_request_target`, `merge_group`, `workflow_run`,
   `workflow_call` or a comment event. Its push branches are named ones (`main`, `integrate/launch`), never a glob,
   so a Dependabot or Renovate branch never starts one.
5. The ACA-2115 guard (`prod-jobs-hosted.script.mjs`) accepts the line only when it is GitHub-hosted, or when it is
   `acx-deploy` and the job binds an Environment. Any other value fails.

**How each deploy job gets its credentials (the same on either runner; no secret in any file):**

| Job | Credentials | From |
| --- | --- | --- |
| `backend` `deploy` | `ENCORE_CLIENT_ID`, `ENCORE_CLIENT_SECRET`, `DEPLOY_GUARD_TOKEN` | secrets of the `dev` / `staging` / `production` Environment |
| `frontends` `deploy`, `edge` | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, the public build keys | secrets of the `dev` / `staging` / `production` Environment |
| `infra-platform` `deploy-staging` / `deploy-production` | no stored secret: GitHub OIDC → the AWS roles `academorix-infra-deploy-staging` / `-production` (their trust pins this workflow file) | `id-token: write` on the job only |
| `release` `mobile-build` | `EXPO_TOKEN` | secret of the `mobile-production` Environment |
| `desktop-release` `publish` | `R2_DOWNLOADS_ACCESS_KEY_ID`, `R2_DOWNLOADS_SECRET_ACCESS_KEY` | secrets of the `desktop-staging` / `desktop-production` Environment |

`HEROUI_AUTH_TOKEN` and `UNIWIND_AUTH_TOKEN` (package installs during a build) are build tokens, not deploy
credentials. They are not covered by rule 3.

**Is the machine shared? (flagged for the CTO; runner setup not changed by t5c).** Box 2 also hosts three
`academorix-ci` runners, which run test jobs (§6a), and the browser runner. The dedicated `acx-deploy` user (no sudo,
`--ephemeral`, its own home) keeps deploy secrets away from other unprivileged users. It does not keep them away from
root. Any account on box 2 that has root, passwordless sudo or the `docker` group can read a running deploy job's
environment and files. If the `academorix-ci` runner user on box 2 has any of these, a test job could reach a deploy
secret during a deploy. **Before the switch, Lukas checks it** (`id <ci runner user>`, `sudo -l -U <ci runner user>`).
If the user has any of them, the CTO chooses: remove them on box 2, or host `acx-deploy` on a machine with no test
runner.

#### Setup on box 2: who does what

- **Agents** never create, see or store a registration token, and never register a runner.
- **The owner creates the registration token.** In GitHub, open the repository's Settings → Actions → Runners →
  New self-hosted runner (Linux, x64); the token is shown in the `config.sh` line there. It is valid for one hour.
  The owner hands it to Lukas **out of band**, never into a file in git, a log, an issue or a chat transcript. For an
  unattended loop the runner needs a fresh token after each job (below), so the owner chooses the mechanism that
  mints one. A GitHub App or a fine-grained token with *Administration: write* on this repository would call
  `POST /repos/{owner}/{repo}/actions/runners/registration-token`. Only the root-owned registrar may read that
  credential, never `acx-deploy`. Until a mechanism exists, the runner takes one job per token Lukas places:
  **needs owner/Lukas**.
- **Lukas, on box 2 (not box 1's lane space):**
  1. Create the service user without sudo and outside the `docker` group:
     `sudo useradd --create-home --shell /bin/bash acx-deploy`. Then check `id acx-deploy` (no `sudo`, no `docker`).
  2. Block the instance metadata service for that user, so a deploy job can't borrow box 2's AWS instance role:
     `sudo iptables -A OUTPUT -m owner --uid-owner acx-deploy -d 169.254.169.254 -j REJECT` (persist it with the
     box's iptables save).
  3. As `acx-deploy`, download and unpack the current Actions runner release into `/home/acx-deploy/runner`. Check
     its SHA-256 against the release page. Install the host tools the deploy steps use: Node 24 via
     `actions/setup-node`, `aws` CLI v2, `jq`, `git`, `curl`. Rootless Docker is needed only if a CDK stack builds an
     image asset; the dry dispatch shows whether one does.
  4. Install `/home/acx-deploy/bin/acx-deploy-once` (mode 0755, owner `acx-deploy`) and the systemd unit below. Then
     run `sudo systemctl daemon-reload && sudo systemctl enable --now acx-deploy-runner`.
  5. Place a token as `/home/acx-deploy/registration-token` (owner `acx-deploy`, mode 0600). Use the owner's
     out-of-band token for the first registration, or let the registrar write one. The script reads the token,
     registers, and **deletes the file right after registering**.
  6. Dry dispatch: dispatch a deploy workflow from the switch branch to staging, and check that the job lands on
     `acx-deploy` (its log's "Runner name"). Then the switch pull request lands.

`/home/acx-deploy/bin/acx-deploy-once`: one registration, one job, a wiped workspace:

```bash
#!/usr/bin/env bash
# One ephemeral registration of acx-deploy: wipe the workspace, register with the token file, run one job.
set -euo pipefail
R=/home/acx-deploy/runner
T=/home/acx-deploy/registration-token
W="${R:?}/_work"
if [ ! -s "$T" ]; then
  echo "acx-deploy: no registration token at $T (needs owner/Lukas); waiting" >&2
  sleep 300
  exit 1
fi
rm -rf -- "${W:?}"
rm -f -- "$R/.runner" "$R/.credentials" "$R/.credentials_rsaparams"
# The token goes through the environment, not argv. If this runner version ignores
# ACTIONS_RUNNER_INPUT_TOKEN, pass --token "$(cat "$T")" instead.
ACTIONS_RUNNER_INPUT_TOKEN="$(cat "$T")" "$R/config.sh" --unattended \
  --url "https://github.com/<owner>/<repo>" \
  --name "acx-deploy-box2-$(date -u +%Y%m%d%H%M%S)" \
  --ephemeral --no-default-labels --labels acx-deploy --work _work
rm -f -- "$T"
exec "$R/run.sh"
```

`/etc/systemd/system/acx-deploy-runner.service`: the loop. Each run of the script is one job; systemd starts the
next registration when it ends. The unit holds no token. A registrar, if the owner provides one, runs as root in
`ExecStartPre=+…` and writes the token file 0600 for `acx-deploy`.

```ini
[Unit]
Description=GitHub Actions deploy runner acx-deploy (ephemeral: one job per registration)
After=network-online.target
Wants=network-online.target

[Service]
User=acx-deploy
Group=acx-deploy
WorkingDirectory=/home/acx-deploy/runner
ExecStart=/home/acx-deploy/bin/acx-deploy-once
Restart=always
RestartSec=10
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=/home/acx-deploy

[Install]
WantedBy=multi-user.target
```

One runner runs one job at a time. Deploys queue behind each other: a backend rollout can take up to 100 minutes,
and the edge waits for the frontends deploy. If the queue hurts, Lukas registers a second instance (another unit,
another runner folder), with the same label and the same rules.

**Hosted minutes per event (t5c; estimate, hosted Linux minutes, a job bills at least 1 minute).**

| Event | this land (deploys on `ubuntu-latest`) | after the `acx-deploy` switch |
| --- | --- | --- |
| push to `main` | about 40–50: the deploys + 2 box gates + `deploy-plan` + changesets `version` | about 3–5: box gates, `deploy-plan`, `version` (0 if `CI_RUNNER` is set) |
| push to `development` | 0 | 0 |
| push to `integrate/launch` | about 30 (dev deploys + box gates) | about 2 (box gates) |
| pull request into `main` | about 1 (`deploy-plan`) | about 1 |
| pull request into `development` | 0 | 0 |
| tag `desktop-v*` | the desktop builds (Linux, Windows ×2, macOS at ×10) + box gate + publish | the desktop builds + box gate (publish on `acx-deploy`) |
| schedule | about 1–2 a day (`secrets-doctor` `staging`) | the same |
| Dependabot / Renovate pull request | 0 (into `main`: `deploy-plan` about 1) | the same |
| a production run by hand | region guard + approval wait (up to 60) + the deploy | region guard + approval wait; the deploy 0 |

## 1. The gates

| Event | GitHub (hosted) | Our machines |
| --- | --- | --- |
| Pull request into `development`, `staging`, `integrate/**` or `launch/**` | nothing (`deploy-plan` only for `integrate/**`) | box-green + the box gate checks on the head, before Mergify merges |
| Pull request into `main` | `deploy-plan` | box-green on the head; Lukas dispatches `e2e` once on the head (our runners) |
| Push to `development` or `integrate/**` (not `integrate/launch`) | nothing | box-green + box gate checks on the landing |
| Push to `integrate/launch` | `box-gate` → the **dev** deploys | the box's verdict on the commit |
| Push to `main` | `box-gate` → the **staging** deploys, `release` | the box's verdict on the merge commit |
| Manual run | `box-gate` → the chosen deploy (staging, staging-aws, dev, prod after `/approve`); `run-tests=true` adds the suite on our runners | the box's verdict on the commit (or the rollback `sha`) |

**Deploys.** A push to `integrate/launch` rolls out to dev: the Encore environment named by the repository variable
`DEV_ENCORE_ENV` (unset: the job skips with a notice; `staging` and production names are refused), GitHub Environment
`dev`, then it queues the demo-world seed. A push to `main` rolls out to staging (`staging`, or
`STAGING_ENCORE_ENV` once the owner sets it). Both wait for the **box gate** on the commit (t5; before, they waited
for **encore tests** in the same run and for `verify` on the same commit). Production is a manual run with `env` =
`prod`, needs the box gate too and waits for the owner ("Production approval" below); its Encore environment is
`prod`, or `production-aws` once the owner sets `PROD_ENCORE_ENV`.

The Workers (landing, console, academy websites, ops console, help centre: `frontends.yml`) and the mobile release
(`release.yml`) need the box gate as well. `review-loop.md` section 3 shows which push updates which environment and
section 1 which URL shows what; their production runs are in "Production approval" below.

The demo seed coverage job (`encore test (seed)`, hours, never gating) runs by hand only, on our runners (§0).

## 2. Which Encore tests a pull request into integrate runs

**Dormant since the CI trim (§0):** `backend.yml` has no `pull_request` trigger at all since t5 (a run by hand with
`run-tests=true` always plans the full suite), so this selection runs only if the owner brings a trigger back. The
planner and its tests stay; box-green runs the Encore suite on our machines.

The `changes` job runs `pnpm academorix ci encore-affected --github-output` on GitHub's merge commit, so the change
set is `HEAD^1..HEAD`: exactly what the tested tree changes on its base. It is read with
`git -c core.quotePath=false diff -z` (`packages/academorix/cli/src/core/scripts/ci/changed-files.script.mjs`), so a non-ASCII name is not turned into a
quoted string that matches nothing; any path outside plain printable ASCII (or with a space, quote or backslash)
runs the full suite. (`lefthook.yml` installs no pre-push hook, so nothing in CI or in a hook calls `planEncoreTests` any more.)

**Full suite** when any of these changed (shared foundations every test stands on): `services/platform/service-kit/**`,
`services/scripts/**` (test runner, shard packing, weights), `services/id/identity/src/modules/identity/services/auth.service.ts` (the one
authHandler / Gateway: every authenticated endpoint runs behind it, and no import or client call leads to it),
a file at the root of `services/` (`encore.app`,
`package.json`, `tsconfig.json`, `vite.config.ts` …; not `endpoints.json`), a workspace
package the backend depends on directly or through another package (today: `api`, `brand`, `domain`, `emails`,
`footbar`, `audit`, `backend-kit`, `collaboration`, `db`, `forms`, `iam`, `identity`, `pdf`, `settings`, `theming`,
`workflows`; its tests, stories and notes excepted), `pnpm-lock.yaml`, the root `package.json`,
`pnpm-workspace.yaml`, `.npmrc`, `packages/academorix/typescript-config/base.json`, `backend.yml`, `.github/actions/**`, or the selection
scripts themselves.

**Otherwise**, starting from the changed files:

1. every changed test file, and every test file of a changed service (nearest `encore.service.ts`);
2. **tests that read the code base** (`ALWAYS` in the module: the audit, config and iam catalog-coverage tests,
   AI sensitive endpoints, commerce financial tags, tenancy domain-connect, review-run and erasure-services
   scans, support ops jobs, config sentinel, consent and video-consent text, help corpus, the lib secret /
   error-code / provider-mode / env-config scans) run on any backend change;
3. **data read at run time outside `services/`** (`READS`): a change under `packages/figentra/i18n/assets/lang/`,
   `apps/academorix/docs/src/internal/domain-connect/`, `apps/e2e/src/__tests__/preview/support/`, `apps/academorix/landing/lib/marketing/` (the public help corpus),
   `apps/` or `packages/` runs the tests that read it, even with no backend change. A guard test fails when a
   test starts reading the file system beyond its folder without being listed;
4. **imports**, at any depth: a file importing (static, re-export, side-effect or dynamic) an affected file is
   affected, including relative imports from `services/` into the rest of the repository;
5. **service calls**, up to two deep (`MAX_CALL_HOPS`): an affected file affects the endpoints it declares
   (`export const x = api(…)`); a file calling one of them through `~encore/clients` is affected. A changed
   migration, JSON or asset, or an affected `encore.service.ts` (middleware), affects every endpoint of its
   service. A client imported without a visible member call counts as calling all of that service;
6. **databases by name**: a changed migration runs every file that reaches that database with
   `SQLDatabase.named("x")` from another service;
7. **Pub/Sub**: an affected subscriber runs the test files that import its topic's module;
8. no test reached but backend code changed: `lib/errors.test.ts` still runs, because `encore test` builds the
   whole app first.

Notes (`*.md`) change nothing. A deleted file still reaches its importers through their import text.

**Why two calls deep and not all the way.** The services call each other densely: following calls without a
limit reaches 65–85 % of the suite from almost any service, because most tests provision a tenant through
`tenancy`, whose endpoint files import half the platform, and an endpoint file that imports something for one
endpoint marks all of its endpoints. Two calls cover a test → endpoint → endpoint-that-reaches-the-change chain.
A break that only shows three calls away is caught by the full suite on the push to `integrate/**` (never
cancelled) and again on the pull request into `main`.

**One job per service (ACA-2356 step 3, CI speed).** An affected selection runs as one parallel job per service:
the planner (`testMatrix` in `packages/academorix/cli/src/core/scripts/ci/encore-affected.script.mjs`) groups the selected files by the nearest folder holding an
`encore.service.ts` (a file outside every service, such as `lib/…`, by its top folder), so a new service gets a job of
its own with nothing to edit. A service past ~5 minutes of measured tests is split into parts (`part` = Vitest
`--shard=k/m` over that service's files only). Services under a minute of measured tests (`MIN_SERVICE_MS`: the
code-base scans in `ALWAYS` reach about ten services for a few seconds each on every backend change) share one
`small services` row. Every row carries its own file list (`files`) and runs on `vars.CI_TEST_RUNNER` (our machines),
heaviest first; jobs are named `encore test affected (n/N) <service>`. Every job pays one Encore start (about 5
minutes, §6), so a change reaching more than `MAX_SERVICE_JOBS` (9, the duration planner's own maximum) rows runs on
the duration shards below instead. The full suite is unchanged. Measured on this tree: a change in
`academy/people` plans 5 rows (people in 4 parts of ~4 minutes, small services), one in `academy/attendance` 2.

**Shards.** One shard per ~5 minutes of measured test time (`SHARD_TARGET_MS`, weights in
`services/scripts/test-weights.json`; an unknown file counts as the median), at least one, at most 9 and the
number of files. Every shard packs the same list by duration and takes its share (`services/vitest.config.ts`
`DurationSequencer`), so shards never overlap or miss a file. Affected shards are named
`encore test affected (n/N)`; full-suite shards `encore test (n/9)`. Runners (ACA-2112): shards 1–7 on
`vars.CI_TEST_RUNNER` (our machines: 7 runners online, so one wave), shards 8–9 on GitHub-hosted `ubuntu-latest`;
the planner writes each shard's runner into the matrix (`SELF_HOSTED_SHARDS`, `HOSTED_SHARDS` in
`packages/academorix/cli/src/core/scripts/ci/encore-affected.script.mjs`). Change those two numbers when the online runner count changes. Step outputs are written as
`name<<delimiter` blocks and a value with a control character is refused.

**Reading a run.** The `backend changes` job's summary shows the mode, the reason and the file list. Reproduce
locally:

```bash
pnpm academorix ci encore-affected --base origin/integrate/launch   # this branch vs integrate
git diff -z --name-only <base> <head> | pnpm academorix ci encore-affected --changed-from -
```

**"encore tests" is green only when** the `changes` job succeeded and either every planned shard passed (full or
affected) or no shard was due (notes only, no backend change, a proven tree on `main`, a deploy-only run). A failed
or cancelled shard, a planned shard that did not run, or a failed `changes` job is red.

## 3. verify on pull requests

**Since CI trim t5 (§0) `ci.yml` runs by hand only, on our self-hosted runners.** Its steps run on every change in
the box gate checks (`box-gate-checks.sh`, step `verify`), over the workspaces the change reaches (`turbo
--filter "...[<base>]"`). What follows describes the narrowing logic the workflow keeps for a run by hand.

`ci.yml` checks out the merge commit with its first parent (`fetch-depth: 2`) and asks
`pnpm academorix ci changed-files verify-scope` whether it may narrow. It runs `turbo run lint typecheck build` and
`turbo run test` with `--affected` (`TURBO_SCM_BASE=HEAD^1`) only for a pull request (into `development`, `staging` or `integrate/**`) whose every
non-note change sits under `apps/`, `packages/`, `services/` or `tests/`. Turbo maps anything else (`tools/**`, such
as the backend lint's `guard-queries.mjs` and `event-versions.mjs`; `.github/**`; `ci/**`; root manifests; docs
data) to no package and would verify nothing, so those, odd paths and every pull request into `main` verify
everything. Turbo itself fails rather than narrows when it cannot read the base. Format, the `tools/ci` tests and
the illustration check always run in full. Pushes verify everything, including every merge into `development`
(ACA-2356 step 3: the narrowed pull request answers early, the push after the merge proves the whole tree).

### The i18n check, and the routine for a reviewer or check lane

`pnpm academorix check i18n` runs `packages/figentra/i18n/scripts/check.mjs` (the same script the console's `lint`, the i18n
package's `lint` and the train precheck run). It fails when a catalogue misses a key, an ICU argument differs, a shell
file (all of `apps/academorix/console/src` and `apps/academorix/mobile`) has a hard-coded string, or a literal `t("key")` / `<T k="key">`
names a key that is not in the catalogue. `packages/figentra/i18n/check.config.json` says what it covers: `shellDirs` /
`shellFiles` (keys and hard-coded strings), `keyDirs` (keys only: the Ops console, and Oversight against its own
catalogue `locales/en/oversight.json`) and `notCatalogueCalls` (folders that call something named `t` that is not this
catalogue, each with its reason). A new app or package that calls `t()` against these locales is added to `keyDirs` in
the same change.

**Routine, on any piece that touches `apps/*/src`, `apps/academorix/mobile` or the locale files (`packages/figentra/i18n/assets/lang`):**
run `pnpm academorix check i18n` in an INSTALLED worktree (it needs `@formatjs/icu-messageformat-parser`; in an uninstalled one it
stops with `ERR_MODULE_NOT_FOUND`, which is "not run", not "passed"), and read its exit status directly:

```bash
pnpm academorix check i18n; echo "exit=$?"          # 0 = clean; 1 = errors, listed one per line
# if its output must be piped (tail, tee), keep the status: set -o pipefail first, or read ${PIPESTATUS[0]}
```

A piece whose keys live in a sibling piece reads red alone: say so in the verdict instead of passing it. Copy the exit
status and the first error lines into the verdict.

## 4. Push to main: one full run gating the deploy

**Superseded by CI trim t5 (§0):** a push to `main` runs no suite on GitHub. The staging deploy needs the box gate
(`box-gate/green` on the merge commit) instead of **encore tests**; the reuse mode below is dormant (it only ever
skipped a GitHub-hosted suite). Kept for the record.

The deploy job needs **encore tests** green on the pushed commit. **By default every push to `main` runs the full
suite (9 shards).**
Since the CI trim (§0) only a pull request into `main` runs `backend.yml`. Its green run still writes the
`encore-proof` the reuse mode below reads, so that mode works as before for a promotion into `main`.

**The reuse mode is off.** It is behind the repository variable **`ENCORE_REUSE_PROOF`**: only the exact value
`true` turns it on; unset, empty or anything else keeps the full suite on every push to `main`. The owner turns it
on (Settings → Secrets and variables → Actions → Variables → New repository variable → Name `ENCORE_REUSE_PROOF`,
Value `true`) and off again by deleting the variable or setting it to `false`; it applies from the next push. Turn
it on only after a few green pull request runs into `main` each show an `encore-proof` artifact on their run page:
the proof below has never run on GitHub (as of 2026-11-14). With the
variable off, the "Already tested?" step is skipped and nothing can set mode `reused`. Pull request runs upload
the `encore-proof` artifact either way, so the mode has proofs to read from the day it is turned on.

With the variable on, the `changes` job skips the suite (mode `reused`) only when it can prove this exact tree
already passed it. GitHub lists no `pull_requests` on a merged
pull request's runs, so each pull request run records what it tested: when **encore tests** is green it uploads an
artifact `encore-proof` (30 days) with `base_ref`, `base_sha` (the tested merge commit's first parent), `head_sha`
(its second parent), `merge_sha`, `mode` and `shards`. The proof:

1. the push merged a pull request into `main` (`commits/{sha}/pulls`); `main` before the push
   (`github.event.before`) is an ancestor of that pull request's head; the pushed commit's tree equals the head's
   tree (merge, squash and rebase all qualify);
2. a `backend.yml` run on that head carries an `encore-proof` with `base_ref` `main`, `mode` `full`, `FULL_SHARDS` (9) shards and
   `head_sha` equal to the head, and its `base_sha` is an ancestor of the head: the merge it tested then has the
   head's tree, which is the pushed tree. This holds without trusting that `main` was never force-pushed;
3. that run's latest attempt shows every shard number 1–9 of `encore test (n/9)` green (distinct numbers) and
   **encore tests** green (read from the jobs API, not from the artifact).

Tree equality also means the workflow that wrote the artifact is the one on `main`. Anything unproven (a pull
request that was behind `main`, a fork's pull request, an expired artifact) runs the full suite as before. The
proof and its run id are in the job log and summary.

## 5. Turbo remote cache (off; infra pending)

**It is off, and stays off until the owner turns it on.** `ci.yml` uses the remote cache only when the repository
variable **`TURBO_REMOTE_CACHE`** is exactly `true` **and** the secrets `TURBO_API` and `TURBO_TEAM` exist. Any of
the three missing means the local cache only, so secrets arriving through the Infisical sync do not switch it on
by themselves. Nothing else in the repository configures a remote cache for `verify` (`turbo.jsonc` has no
`remoteCache` block).

**Two preconditions before setting `TURBO_REMOTE_CACHE=true`:**

1. **The remote cache signature is on.** `remoteCache.signature: true` in `turbo.jsonc`, and
   `TURBO_REMOTE_CACHE_SIGNATURE_KEY` set as a repository secret (value set by a human) and passed to the
   `verify` job. Turbo then signs every artifact it uploads (HMAC) and refuses one whose signature does not
   match, so an object changed in the bucket, or uploaded by anything without the key, is a cache miss, not a
   replayed result. Neither is in place today: it is a small change to `turbo.jsonc` and `ci.yml`, made in the
   same pull request that proves the server.
2. **The gates of `main` do not read the remote cache.** A pull request into `main` and a push to `main` must
   build and test the tree themselves. `ci.yml` already does this: a pull request into `main` uses the local
   cache only, and a push to `main` writes to the remote cache but never reads it (`local:rw,remote:w`; local
   only when it gets no write token). Check it in the first runs after enabling: the step "Turbo remote cache
   (when configured)" prints the mode, and it must never print `remote:r` or `remote:rw` on those two events.

A cache hit replays a task's result, so whoever can write the cache can make `verify` skip work. The rule: **no
write credential ever reaches a pull request**, including pull requests from branches of this repository, whose
code can read every repository secret.

| Run | Credential | Turbo |
| --- | --- | --- |
| `TURBO_REMOTE_CACHE` not `true`, or `TURBO_API` / `TURBO_TEAM` unset | none | local cache only (today) |
| Pull request into `integrate/**` | `TURBO_READ_TOKEN` (repository secret); the server must refuse every write with it | `TURBO_CACHE=local:rw,remote:r` |
| Pull request into `main` | none | local cache only (a gate never reads the remote cache) |
| Push to `integrate/launch` | a short-lived write token, traded for the job's GitHub OIDC token | `local:rw,remote:rw` |
| Push to `main` | the same write token | `local:rw,remote:w` (writes, never reads); no token: local cache only |
| Push to another `integrate/*` branch | `TURBO_READ_TOKEN` (the exchange is refused) | `local:rw,remote:r` |

The write exchange: the job (permission `id-token: write`) requests an OIDC token with audience `turbo-cache` and
sends it as `Authorization: Bearer <jwt>` to `POST $TURBO_API/ci/token`, which answers `{"token": "<write token>"}`.
The server must verify the JWT against GitHub's issuer (`https://token.actions.githubusercontent.com`, its JWKS),
`aud == "turbo-cache"`, `repository == "academorix/academorix-legacy"`, `event_name == "push"`, `ref` exactly
`refs/heads/main` or `refs/heads/integrate/launch` (no other integrate branch), and `job_workflow_ref` exactly
`academorix/academorix-legacy/.github/workflows/ci.yml@<that ref>`, then mint a write token valid for at most 2
hours. A pull request's OIDC token carries `event_name: pull_request` and `ref: refs/pull/<n>/merge`, so it never
gets one; nor does a push to any other branch. If the exchange fails the push reads only.

Future requirement: once the plan enforces branch protection (GitHub Team), also require `ref_protected == "true"`.
Today the claim is `"false"` for every branch, and because nothing stops a direct push to `main` (see the top),
the write token is only as safe as the discipline that keeps `main` and `integrate/launch` reviewed.

Stack for the CDK app on `feat/infra-platform` (account and region per the data-residency rule: `me-central-1`):

| Piece | What |
| --- | --- |
| S3 bucket | private, Block Public Access on, SSE-S3 (or KMS), lifecycle: expire objects after 14 days; build outputs only, never personal data |
| Cache server | the open-source `ducktors/turborepo-remote-cache` (MIT) with `STORAGE_PROVIDER=s3`, `STORAGE_PATH=<bucket>`, `AWS_REGION=me-central-1`, on Lambda (function URL) or one small Fargate task behind an ALB with TLS |
| Auth in front of it | it has one kind of token, so put an authorizer in front (API Gateway Lambda authorizer, or a small proxy): `GET` / `HEAD` artifact routes accept the read token or a write token; `PUT` / `POST` artifact routes accept a write token only; `POST /ci/token` does the OIDC exchange above |
| IAM | the server's role: `s3:GetObject`, `s3:PutObject` on `arn:aws:s3:::<bucket>/*` and `s3:ListBucket` on the bucket; the authorizer needs none |
| Secrets | Infisical `/ci`: `TURBO_API` (the server URL), `TURBO_TEAM` (e.g. `team_academorix`), `TURBO_READ_TOKEN`; synced to the repository's Actions secrets. The write-token signing key stays server-side only |
| Required before enabling (precondition 1) | `TURBO_REMOTE_CACHE_SIGNATURE_KEY` with `remoteCache.signature: true` in `turbo.jsonc` (HMAC-signed artifacts; detects tampering in the bucket) |
| Switch | repository variable `TURBO_REMOTE_CACHE` = `true`, set by the owner last, after both preconditions |

Fork pull requests get no secrets and no remote cache.

## 6. Setup cost per shard (run 43277661321, push to integrate/launch, 2026-11-12)

| Step | Seconds | Cached? |
| --- | --- | --- |
| Checkout | 3–5 | — |
| `./.github/actions/setup` (pnpm store 1.09 GB restore ~17 s, frozen install 7.5 s) | 25–42 | pnpm store: yes (`setup-node` `cache: pnpm`) |
| Encore CLI | 2–5 | yes (`encore-cli` action, per version) |
| `encore test` start: build + Postgres + migrations, before Vitest | ~18 | no: a restored daemon socket or database would be stale (`encore-cli` action) |
| Vitest import / transform inside the run | ~15 | no |

About 70 s of overhead per shard, ~28 runner-minutes per 24-shard run, on top of ~115 minutes of tests. In that
run the shards waited 9–15 minutes in the queue before starting: with 24 jobs per run, runner capacity, not test
time, set the wall clock. Fewer shards per pull request is the main saving.

## 6a. Hosted runners for e2e, and their minutes (ACA-2112, CTO ruling 23 Nov)

**Since CI trim t5 (§0) e2e runs on our self-hosted runners only:** the `hosted` option of the input `runner` is
gone (the input keeps `self-hosted`, so `-f runner=self-hosted` still works), `e2e-backend` has `max-parallel: 1`,
and no e2e job names a GitHub-hosted label. The t4 text below is kept for the history; where it mentions
`runner=hosted`, that option no longer exists.

**Since CI trim t4 (CTO 1 Dec, FIG-88), e2e runs on our self-hosted runners by default.** Every job of `e2e.yml`
(a11y, landing 1–2, demo world, journeys 1–2, console 1–4, mobile-contract) has the same `runs-on`:
`inputs.runner == 'hosted'` → `ubuntu-latest`, otherwise `vars.CI_TEST_RUNNER || vars.CI_RUNNER`, the labels
`backend.yml`'s `encore test` shards already run on (7 runners online: box 2 has 3, the runner box 4). The dispatch
input `runner` defaults to `self-hosted`; the weekly schedule has no inputs, so it is always self-hosted. With neither
variable set the run fails at start instead of quietly spending hosted minutes.

On our machines several runners share one machine, so the jobs do what they did before ACA-2112: Chromium's system
libraries install under the machine-wide apt lock (`/tmp/academorix-ci-apt.lock`) and the browser goes into the
runner's own temp folder, and the seven backend rows run **one at a time** (`max-parallel: 1`; 7 with
`runner=hosted`). A backend row's console sits on :3200 or :4200, the only local origins the API accepts, and the
Encore daemon holds fixed ports (9400, 9500) per machine: rows that ran together on one machine collided on 17 Nov.
At most 3 `e2e` rows and the demo world run together, then one backend row, so `backend.yml`'s shards still find
runners. Wall time on our machines, from train 20i's row times: the demo world about 18 minutes (a11y and landing
beside it), then the backend rows one after another, 9 + 11 + 8 + 13 + 11 + 4 + 2 = 58, so **about 80 minutes** plus
any queueing, longer if the machines are busy. That is fine for a weekly run and one run per promotion.

**`runner=hosted` (one run, chosen by hand).** The ACA-2112 shape: a fresh GitHub-hosted VM per job with Docker
(Encore's Postgres) and passwordless sudo (`playwright install --with-deps chromium`), all seven backend rows at
once. On train 20i the console shards waited 32–61 minutes for one of our runners, which is why e2e moved to hosted
runners then; with e2e off pull requests and pushes (t3), minutes matter more than queueing. Either way: the Encore
CLI from the shared `encore-cli` action, and only the HeroUI / Uniwind Pro licence secrets. No deploy credential
(`pnpm academorix ci prod-jobs-hosted`); `packages/academorix/cli/__tests__/ci/e2e-hosted.test.mjs` pins the runners,
the cap and the input (its name is from ACA-2112). The Encore test shards stay on our machines except shards 8–9 (§2).

**Hosted minutes of a run or a commit.** GitHub bills each hosted job from its start to its end, rounded up to the
whole minute (queueing is free), times the OS multiplier (Linux 1, Windows 2, macOS 10); our own runners are free.

```bash
pnpm academorix ci hosted-minutes --run 45160537033          # one workflow run (every attempt)
pnpm academorix ci hosted-minutes --pr 1009                  # every run of the pull request's head commit
pnpm academorix ci hosted-minutes --sha <commit> --json      # machine-readable
```

It only reads (`gh api` GETs): locally `gh auth login`; in a workflow, `GH_TOKEN: ${{ github.token }}` with
`actions: read` (and `pull-requests: read` for `--pr`).

**Minutes estimate (t4).** e2e on our runners (the default, and every weekly run): **0 hosted minutes**. A run with
`runner=hosted`: from train 20i's measured run times of the jobs (each rounded up), demo world 18, console
9 + 11 + 8 + 13, journeys 11 + 4, landing 7 + 4, a11y 4, mobile-contract 2 = **91 minutes**; the CTO's budget for a
slow hosted run is about 230 (a standard runner loaded the demo world in 15–30 minutes). Per promotion into `main`
(one dispatch by Lukas) and per week: 0 by default, 91–230 only if someone picks `hosted`. The `backend` full suite
still runs 2 of its 9 shards on hosted runners: 2 × 14 (about 115 / 9 minutes of tests and setup) to 2 × 23 (20i's
204 shard-minutes / 9) = **28–46 hosted Linux minutes** per full run (a push that lands a change, a pull request into
`main`). Before t3 and t4, e2e added its 91 hosted minutes to every such run (about 120–140 together).

## 7. One automatic retry of a machine fault (owner, 18 Nov 2026: "factory OK")

When a `ci`, `backend` or `e2e` run fails, `machine-fault-retry.yml` (on a GitHub-hosted runner, from `main`) reads
the failed jobs' logs. If at least one shows a fault listed in `packages/academorix/cli/src/config/ci/machine-faults.json`, it re-runs the run's failed
jobs once, with one "re-run failed jobs" call, so every machine-fault job gets its retry. A real failure in the same
run runs again with them; the summary names it as real, and its second result is final. A run whose failures match no
listed fault is never re-run, and a second attempt is never re-run again. A job that failed without a listed fault and passes only on the second attempt is written as flaky, and the retry job ends red, so a second-run pass never hides it. Each decision is in the retry run's summary:
the job, the fault, the result. No person re-runs anything. Adding or widening a fault in the list is a pull request
the lead reads.

## 8. The check scripts in `tools/ci`

Plain Node scripts (no workspace; their tests run in `ci.yml` "Repository checks" through `pnpm academorix test ci`).
Each member's `lint` or `build` calls the ones it needs, so the gates above run them without a separate step.

| Script | What it does and where it runs |
| --- | --- |
| `console-bundle-budget.mjs` (`pnpm academorix check console-budget`) | gzip budget for the console build: initial load, total tripwire, largest chunk; numbers and their history in `console-bundle-budget.json`. Chained onto the console `build` script, so the `verify` build fails when the initial load goes over. Owner decision 2026-10-18 (row 3.8): the initial budget is locked at the current size and ratchets down 5 % per console release: `pnpm academorix release version` runs `--ratchet`, so the "Version Packages" pull request carries the lower budget; `--lock` after a build tightens it to the measured size and never raises it; `--report` prints sizes only. |
| `oversight-bundle-budget.mjs` | the same budget for `apps/oversight/oversight` (`oversight-bundle-budget.json`; same flags, `--dist <dir>` measures another build). Chained onto the Oversight `build` script. |
| `console-no-fixtures.mjs` | scans `apps/academorix/console/dist` for fixture and demo markers; chained onto the console `build` script, so every build fails on a hit. |
| `check-query-keys.mjs` | ratchet against hand-written query keys (`queryKey: [...]`, `getQueryData([...])` / `setQueryData([...])`) and `newIdempotencyKey()` outside `generated/` (row 14.7). Today's sites are frozen in `query-keys-baseline.json`, which may only shrink (`--write` after moving a file onto generated hooks). Part of the `lint` of api, console, mobile, operator, oversight and oversight-api. |
| `check-rtl.mjs` | fails on physical-direction classes and styles (`ml-4`, `left-0`, `text-left`, `margin-left` …) and on pointing icons that do not mirror; the escape hatch is an `rtl-physical:` comment (`apps/academorix/docs/src/internal/standards/console-conventions.md` "RTL rules"). Part of the `lint` of the console, operator, oversight and web apps and the shared packages (mobile uses `check-rtl-icons.mjs`). |
| `check-illustrations.mjs` (`pnpm academorix check illustrations`) | fails when a file draws its own `<svg>` instead of using the brand illustration set, unless it is listed in `illustration-allowlist.json` (`apps/academorix/docs/src/internal/standards/ui.md` §4, "Illustrations only from the brand set"). Part of the `lint` of every app except studio and pitch; `ci.yml` also runs it over the shared packages. |
| `check-ai-deps.mjs` (`pnpm academorix check ai-deps`) | fails when a `package.json` (or a Python manifest under `workers/`) names a dependency the AI and video infrastructure decisions rule out (agent frameworks, Kafka clients, graph databases, vLLM, AGPL detectors). Part of the backend `lint`. |
| `check-migration-numbers.mjs` (`pnpm academorix check migrations`) | every `migrations` folder under `services/` has unique numbers (Encore refuses a duplicate for the whole app); in verify's repository checks. |
| `check-migration-safety.mjs` (`pnpm academorix check migration-safety [--base <ref>]`) | advisory: one line per risky statement (drop, rename, type change, NOT NULL without default, UPDATE / DELETE, constraint or plain index on an existing table) in the migrations added or changed since the base; exit 1 only for an un-allowed DROP or RENAME (`-- migration-safety: allow <reason>` on the line above); not in CI yet. |
| `test-layout.script.mjs` (`pnpm academorix check test-layout`) | the test layout guard (ACA-2958): fails on a test file outside a `__tests__/` folder, on any `*.spec.*` file and on a root `tests/` folder; the allow-list (vendored `.agents/skills/` only) is `TEST_LAYOUT_ALLOW` in the script. A blocking step of `ci.yml`, before the repository layout step. |
| `check-migration-order.mjs` (`pnpm academorix check migration-order`, part of `pnpm academorix check migrations`) | ACA-2851, the merge-time migration-order gate: a branch may only ADD migrations numbered above its base's highest per database (Encore skips a migration at or below the version a database recorded, silently). Compares the working tree (or `--head <rev>`) with the merge-base AND the tip of the base: `--base <rev>` or `MIGRATION_ORDER_BASE` (a train base), else `origin/development`, else `development`. CI sets `MIGRATION_ORDER_BASE=HEAD^1` (a pull request's merge commit: its first parent is the base tip); box-green runs `migrations:check` as a gate step. No resolvable base or merge-base fails the check. Names the file and the next free number. |
| `migration-deploy-guard.mjs` (`pnpm academorix check migration-guard`) | ACA-2851, the deploy-time guard: see "Migration order" below. |
| `migration-sweep.mjs` (`pnpm academorix check migration-sweep [--base] [--deployed] [--applied file.json] [--refs 'refs/heads/feat/*'] [<rev>…]`) | ACA-2851, the all-migrations sweep: over development and the branches or trains named, reports duplicates (one number twice in a database folder) and "below deployed" (a migration the deployed revision does not hold, at or below its highest or the applied version given). Read-only. |
| `root-scripts.function.mjs` (`pnpm academorix check root-scripts`) | ACA-2999, the root-scripts guard: the root `package.json` keeps only the standard entry points and the aliases a gate file still calls (`packages/academorix/cli/src/config/root-scripts.config.mjs`); any other script fails, and an alias fails once no gate file calls it. Runs in `academorix verify`. |
| `changed-files.mjs`, `encore-affected.mjs` | what a pull request changed and which tests and workspaces it reaches: sections 2 and 3. |
| `production-approval.mjs` | the logic of the production gate: "Production approval" below. |
| `dependency-scan.mjs` (`pnpm academorix check dependency-scan`) | OSV-Scanner over every tracked lockfile, after checking `osv-scanner.toml` (one advisory per ignore, a reason, an expiry at most 90 days ahead); fails on any finding or scanner error. Runs in `security-scans.yml` (with actionlint, and zizmor report-only) on lockfile and `.github/` pull requests, merges to main / development and nightly; never part of verify. `apps/academorix/docs/src/internal/security/t15-controls.md` section 7. |

**Where each check's config lives.** A file a tool also reads outside CI stays in the app: `wrangler.jsonc`,
`open-next.config.ts` (the web apps) and `apps/e2e/playwright.config.ts`. The Landing's Lighthouse budgets are data in `apps/academorix/landing/lighthouse.config.json`, read by the
`lighthouse` step of `pnpm academorix ci local` (the workflows run no Lighthouse job). The console's initial-load budget is
`packages/academorix/cli/src/config/check/console-bundle-budget.json`, run by `build`; the console a11y routes are in `apps/e2e/src/__tests__/a11y/console.test.ts`.

## 9. Landing a branch: `pnpm academorix gen landing`
## 8a. Migration order (ACA-2851, CTO 29 Nov, FIG-88)

Encore records one number per database (`schema_migrations.version`, the last migration applied) and runs only the
files numbered above it. A migration numbered at or below a database's applied version never runs, and nobody is told.
Three layers stop that:

1. **Merge time**: `pnpm migrations:check` (verify, CI "Repository checks", box-green gate step) refuses a branch that
   adds a migration at or below its base's highest for that database. Trains renumber on rebase.
2. **Deploy time, the safety net**: `packages/academorix/cli/src/core/scripts/check/migration-deploy-guard.mjs` runs before every backend roll:
   `backend.yml` (deploy job, staging / dev / prod and rollbacks), `packages/academorix/cli/src/core/scripts/box/academorix-deploy` (box staging and
   production) and `packages/academorix/cli/src/core/scripts/deploy/deploy-backend.sh` (by hand). It reads the deployed revision from the environment's
   `<base>/health` and every database's applied migration versions with ONE `GET <base>/internal/deploy/migrations`
   (config service, `services/platform/config/src/modules/deploy/actions/deploy-guard.ts`), and compares the release against each database's
   **applied set, file by file** (below). `<base>` is
   `DEPLOY_GUARD_BASE_URL` when set (an https origin; a variable of each GitHub Environment, never repository-wide), else `https://<env>-academorix-xt52.encr.app`.
   Local use: `pnpm academorix check migration-guard --dry-run --env <env> --release <sha> [--deployed-sha <sha>] [--applied file.json]`
   (`{"<database>": <version> | [<versions>] | null}`: one number is what Encore records, a list a whole applied set;
   the two hand-given inputs are refused without `--dry-run`).
3. **Sweep**: `pnpm academorix check migration-sweep` reports duplicates and "below deployed" across development and the branches on
   their way, before they board.

**The applied set, file by file (round 2 wave c2, CTO 29 Nov 2026, FIG-88).** For every database the guard sorts the
release's up files against the highest applied version:

- numbered **above** it: passes (this roll runs it);
- numbered at or below it and **in the applied set**: passes (it already ran);
- numbered at or below it and **not in the applied set**: flagged (Encore would skip it). The line names the service,
  the exact file, why it is not in the set, and the next free number (`Renumber it to 20 (the next free number).`;
  consecutive when one database has several: 20, 21, …). Advisory: a warning. Blocking: the roll is refused.

Encore keeps ONE row (the last version applied), so the guard rebuilds the set below it: the recorded number is applied
(its file is the deployed revision's file with that number when the deployed revision has one, else the release's only
file with it); every other file below it is applied unless a commit on the **first-parent line** of the release or of
the deployed revision held a higher migration of that folder (at most the highest) without it, or deleted it while a
higher one stayed. A roll of that commit moved the database past the file without running it, and the line names that
commit. If the environment ever records more than one version, the record is the whole set. A shallow clone cannot
prove any of this, so it is a problem (advisory warns, blocking refuses); every caller checks out full history. Each
database's line shows the result: `care/safety (safety): applied 19; release files in the applied set: 1-16, 19; NOT
applied: 17-18`.

**The roll ledger (round 3, CTO Idris 29 Nov 2026, FIG-88).** Encore keeps one row, so inference from git alone misses
a roll of a commit on neither first-parent line (a train that migrated, was rolled back and was re-cut: N1) and lets a
same-number file renamed or edited after a rollback through (N2). So every deploy path now records each SUCCESSFUL
roll, and the guard reads those records as the applied set.

- *Threat model (stated first; the tests verify only against it).* No production database credential on the box or in
  CI (unchanged). The ledger cannot be rewritten or deleted through any API: it can only be appended, with the token. A
  forged or replayed POST without the token gets `404` and writes nothing. With the token (a deploy secret) the worst
  case is an extra record, and it can never let an UNAPPLIED file pass: the server binds a record to the build it
  serves, the guard takes that commit's files from git, and a record git cannot confirm can only add refusals (chosen
  approach: "an extra record only makes the guard stricter"). No token or secret value is in a record, an answer, a hash or an audit line. Advisory warns (exit 0),
  blocking refuses (exit 1).
- *What a record is.* `POST <base>/internal/deploy/rolls` (config service, `deploy-ledger.ts`; table
  `deploy_rolls` + `deploy_roll_trees`, config migration 4): `{ env, sha, writer, databases: [{ name, files: [{ file,
  sha256 }] }] }`, every database the release declares with its up migration files and the SHA-256 of each file's
  contents. The server accepts it only when `env` is its own environment and `sha` is the revision it is serving
  (`409` otherwise: a roll that did not finish never serves its commit, so it writes nothing), keeps ONE record per
  Encore deploy id (taken from the runtime; a replay appends nothing and answers the existing record), and adds per
  database the applied version it reads from that database itself at that moment (never the caller's word). Records
  are append-only: no route changes or removes one, RLS ENABLE + FORCE admits rows only inside the ledger store's own
  transaction, and triggers refuse UPDATE, DELETE and TRUNCATE for everyone. `GET <base>/internal/deploy/rolls?after=<id>`
  pages through the records (oldest first). Both routes use `DeployGuardToken` exactly as the migrations route does
  (constant time; unset, short, missing, repeated or wrong: the identical `404` before the body, a database or the
  ledger is read or written), are rate-limited per address (10 / 60 calls a minute), `sensitive`, and write one audit
  line per call (`audit deploy.rolls.record` / `audit deploy.rolls.read`: outcome, reason, record id and count,
  revision; never a token).
- *The writers.* `packages/academorix/cli/src/core/scripts/check/migration-roll-ledger.mjs`, run by `backend.yml` (step "Record the roll in the migration
  ledger", only when the roll-out step succeeded; `continue-on-error`), by `packages/academorix/cli/src/core/scripts/box/academorix-deploy` (only after
  `ROLLOUT end <sha> rc=0`; the installed copy, through `deploy-guard-env`) and by `packages/academorix/cli/src/core/scripts/deploy/deploy-backend.sh`
  (after the rollout). It waits until `/health` reports the release, POSTs, retries a `409`, and compares the digest
  the server answers with its own: a record for this deploy with OTHER content is reported loudly (`NOT RECORDED: a
  record for this deploy already exists ... with OTHER content`). A write that fails never fails the deploy (the roll
  stands); it leaves a gap the guard judges from git, and it can be re-run by hand while the same deploy serves:
  `DEPLOY_GUARD_TOKEN=… node packages/academorix/cli/src/core/scripts/check/migration-roll-ledger.mjs --env <env> --release <sha> --writer hand`.
- *How the guard reads it.* Per database, the first record that read its applied version sets the **boundary**: at or
  below it, history is older than the ledger and git first-parent inference decides (round 2); above it, the ledger.
  Every later increase of the applied version is owned by the record that saw it: the part its own files reach was
  run by that roll (exactly its files with those numbers); the rest (above the record's highest file, or after a
  record that could not read the database) was moved by something the ledger did not record (a roll that migrated and
  then failed, a path that writes no record) and is judged from git, as is everything above the last record (the
  tail). For a release file at or below the highest applied: (1) **hash rule (N2)**: the ledger holds its number under
  another name or another SHA-256: refused, naming the file and its hash, the ledger's file, hash, commit and record,
  and the next free number; (2) at or below the boundary: git; (3) in a range a record's roll owns: no file with that
  number in that roll's files: refused (`roll <sha> (ledger #n, <time>) moved <db> from 16 to 19 without a file
  numbered 17, so Encore will never run one`); this exact file: applied. A record's env, sha, deploy id and applied
  versions are the server's own; only its file lists are the writer's. So where git has the record's commit the guard
  uses the commit's own files (a record whose list differs is itself a refusal: `ledger record #n ... does not match
  git at that commit`), and where git does not have it the record's list can only refuse: it never proves a file ran,
  and git decides; (4) otherwise: git. The next free number is above the highest
  applied, the release's highest and the ledger's highest. An applied migration whose contents changed is now
  refused by the hash rule (round 2 only warned): it never runs again, so revert the edit or move it to a new file.
- *What the output says.* `ledger for staging-gcp: 14 record(s), #1 <time> (<sha>) to #14 <time> (<sha>); per database,
  versions at or below its first recorded version are judged from git history (older than the ledger), versions above
  it from the ledger`, and per database `...; ledger since #1 <time> (<sha>, applied 16): 1-16 from git history (before
  the ledger), 17-19 from the ledger (unrecorded 18: git history)`.
- *Bootstrap.* Nothing is migrated in: the first successful roll after round 3 lands writes the first record. Until then
  the guard prints `ledger for <env>: no record yet (bootstrap: the first successful roll after round 3 lands writes the
  first); every database is judged from git history (round 2 rules)`. A deployed build from before round 3 answers `404`
  on the ledger route (the token was just accepted by the migrations route): `ledger: the deployed build answers 404 on
  /internal/deploy/rolls (a build from before the ledger); every database is judged from git history (round 2 rules)`.
  Any other failure to read the ledger is a problem like any other (advisory warns, blocking refuses), never "no
  ledger". In a dry run, `--ledger <file.json>` gives one whole GET answer by hand.
- *Token.* The same `DeployGuardToken` / `DEPLOY_GUARD_TOKEN` as the migrations route: the writers are the deploy
  paths that already hold it, in the same stores, so a separate write token would sit next to it and separate nothing;
  the server-side binding (this environment, this revision, one record per deploy) and the git check are what limit a
  token holder. No new secret.

**The retire list: recovering from a bad ledger record (round 4, CTO Idris 29 Nov 2026, FIG-88).** The ledger is
append-only even for its owner, so a bad record (a forged file list, a writer fault, a row a later, stricter reader
cannot parse) can never be edited or deleted. Once the guard blocks, one such record would refuse every deploy for
ever. Instead, two people RETIRE it: a retire is its own append-only record, and from then on the guard ignores the
retired record and says so.

- *Threat model (stated first; the tests verify only against it).* One person cannot retire a record: a retire names a
  proposer and a SECOND approver, two different people on the approver list with two different keys, and carries both
  people's SSH signatures over its exact text; self-approval (one name twice, or one key under two names) is refused by
  the endpoint and again by the table. A key is its canonical key material: the 32 Ed25519 bytes with the sign bit
  (the top bit of byte 31) masked, never its type prefix, sign bit, FIDO application, comment or name (rounds 5 and 7).
  Whoever holds one private key can sign both as `ssh-ed25519` and as `sk-ssh-ed25519@openssh.com`, and as A and as
  -A (the same bytes with the sign bit flipped: the scalar a gives -a), so the same key listed under both prefixes, or
  as A and -A, under two names is one person. The approver list refuses that when it loads (every retire is then
  refused until the list is fixed), a retire whose two keys are one canonical key material is refused again, the
  table stores and compares both canonical key materials, and only the canonical encoding of a key in the prime-order
  subgroup is accepted (on the curve, not of small order, and no A + T with T of small order: A's own scalar signs for
  that too, and its bytes differ from A's, so it is refused outright). Signatures are still verified under the exact listed key; the masked material is for
  comparing identities only. Only `ssh-ed25519` and `sk-ssh-ed25519@openssh.com` keys are accepted: an ECDSA,
  sk-ECDSA, RSA, DSA, certificate or unknown key type on the list makes it unusable, and a signature in such a type
  never verifies (round 7). A retire never makes an UNAPPLIED file pass: the guard uses nothing the retired
  record says, and no range recorded before it proves a file ran any more (those ranges keep their refusals), so the
  guard only becomes stricter or equal, except for the refusals the retired record itself caused (proved over
  generated ledgers in `packages/academorix/cli/__tests__/ci/migration-retire.test.mjs`). No route changes or removes a retire or a record; the
  table (`deploy_roll_retires`, config migration 5) refuses UPDATE, DELETE and TRUNCATE for everyone, its owner
  included, and has RLS ENABLE + FORCE. The token is never in an answer, an output line or an audit line.
- *The route.* `POST <base>/internal/deploy/retires` (config service, `deploy-retire.ts`): `{ env, record,
  recordDigest, reason, issued, proposer: { name, signature }, approver: { name, signature } }`. The same
  `DeployGuardToken` as the ledger (constant time; unset, short, missing, repeated or wrong: the identical `404` before
  the body is read or the database is touched), 5 calls a minute per address (`429`), `sensitive`. Then, in order: this
  environment (`409`), `issued` at most 72 hours old and not in the future (`400`), two different names (`403`, before
  any signature is read), both on this release's approver list with two different keys (`403`), both signatures over
  this exact retire (`403`), and the store appends it only when this environment's ledger holds that record id with
  that digest (`409` otherwise). One retire per record: a second one appends nothing and answers the first one's id.
  One audit line per call (`audit deploy.retires.record`: outcome, reason, record id, retire id, revision; the two
  people's names only once both signatures verified; never a token or a signature).
- *Who approves, and how the approver is authenticated (the decision).* The deploy token names nobody, so it cannot
  show who approved. Each person signs the retire's text with their OWN SSH key (`ssh-keygen -Y sign -n
  deploy-retire@academorix.com`; Ed25519, or a hardware-backed `sk-ssh-ed25519` key, which must be touched; no other
  key type is accepted); the private key never leaves their machine or hardware key. The server checks both
  signatures against the public keys in
  `services/platform/config/src/modules/deploy_retire/functions/deploy-retire-approvers.ts`, a file of the release: adding or removing an approver is a
  reviewed commit the owner and Qossai approve, and it takes effect only with the release that carries it, so a token
  holder alone
  can neither sign nor add a name. No shared secret is in a file and no new secret is introduced. The sk-ed25519
  "touched" check proves only that the flag was set; hardware-key assurance rests on the reviewer of the approver list.
  (The flag is a byte inside the signed data: whoever holds the private key can set it in software, so code cannot tell
  a hardware key from a plain one, nor two keys of one person from two people. The reviewer of
  `deploy-retire-approvers.ts` checks that each entry is a different human and that a key listed as hardware-backed
  really lives on that person's hardware key.) While the list holds
  fewer than two people every retire is refused. The approvers are the owner and Qossai, two humans, plus whoever they
  add; the CTO persona never holds a key.
- *How to retire a record.*
  1. Find it. The guard names an unreadable record (`the deployed build cannot read ledger record #<id> (digest
     <sha256>)`); for any other record, read its digest:
     `DEPLOY_GUARD_TOKEN=… node packages/academorix/cli/src/core/scripts/check/migration-retire.mjs show --env <env> --record <id>`.
  2. The proposer writes the text (one line of reason, 10-500 printable ASCII characters; name the issue):
     `node packages/academorix/cli/src/core/scripts/check/migration-retire.mjs text --env <env> --record <id> --record-digest <sha256> --reason "<why>"
     --proposer <name> --approver <name> > retire.txt`.
  3. The proposer signs it (`ssh-keygen -Y sign -f ~/.ssh/<key> -n deploy-retire@academorix.com retire.txt`, then renames
     `retire.txt.sig` to `proposer.sig`) and sends both files to the approver. The approver reads the text, checks the
     record against the guard's output, and signs the SAME file with their own key (`approver.sig`). Both signatures
     must be made within 72 hours of the `issued` line, or the text is written again.
  4. Either person submits it: `DEPLOY_GUARD_TOKEN=… node packages/academorix/cli/src/core/scripts/check/migration-retire.mjs submit --env <env> --text
     retire.txt --proposer-signature proposer.sig --approver-signature approver.sig`. It prints `RETIRED record #<id>
     of <env> (retire #<n>, proposed by <a>, approved by <b>)`, or the refusal.
- *How to verify afterwards.* `migration-retire.mjs show --env <env> --record <id>` prints `already RETIRED (retire #<n>,
  <time>, proposed by <a>, approved by <b>)`; the next guard run (or `pnpm academorix check migration-guard --dry-run --env <env>
  --release <sha>`) prints `ledger: record #<id> RETIRED (retire #<n>, <time>, proposed by <a>, approved by <b>:
  <reason>); ignored: …` and no longer names that record; the config service's log holds `audit deploy.retires.record`
  with outcome `retired`. Record the retire (record id, retire id, both names, reason) in the decision log (FIG-88).
- *What the guard does with it.* The ledger answer carries a retired record as `retired` (never as a record) and a
  record the deployed build cannot read as `unreadable` (its id and digest; the guard treats it as an unreadable
  ledger: advisory warns, blocking refuses, until it is retired or the reader is fixed). A retired record reads like a
  record that could not read any database: the range the next record moved is judged from git, every range recorded
  before the retire keeps its refusals and proves no file ran any more, and the hash rule keeps every other record's
  files. Retiring every record is the round 2 rules again (`no record left that is not retired`).

Old migrations never change: a formatting-only edit to an applied migration warns now and refuses after the blocking flip.

**Rollback** (rolling an older release, then rolling forward again):

- rolling back to a release whose migrations are all at or below the applied version passes, with the warning
  `applied version N is above the release's highest migration M (a rollback?)`; Encore runs nothing and never runs a
  down file;
- rolling forward again: every file the rolled-back-from release carried has run, so it passes; only a file that came
  in AFTER a higher one had already rolled (17 and 18 merged after 19 rolled alone) is flagged, naming the commit that
  rolled 19 without it. Renumber those files above the highest (the guard prints the numbers) in a reviewed change and
  roll that;
- never renumber a file that has run: it would run twice. If a flagged file's changes are already in the database (a
  human with database access checks, in the Encore console; the guard never can), the history is wrong about it: roll
  that one release with `packages/academorix/cli/src/config/ci/migration-guard.json` set to advisory in a reviewed change, then set it back.

**Retry** (a roll that migrated and then failed, so the environment still serves the old revision):

- a plain retry of the same release passes: its files ran in that roll, and its history shows them arriving in order
  (the database line shows `NOT applied` for none of them);
- a dirty `schema_migrations` (a migration stopped half-way) is refused in blocking mode until a human repairs it
  (`encore db` by the owner, never from the box); do not retry over it;
- a retry from a different commit than the one that migrated is judged like any other release. The migrating roll
  wrote no record, so its versions are an unrecorded range: git decides them (files it carries that the migrating
  roll did not carry are flagged only when that roll's commit is on a first-parent line; see the out-of-model note on
  failed rolls), and the hash rule still refuses a number a recorded roll carried as another file.

**No database credential (CTO 29 Nov 2026, FIG-88).** Neither box 1 nor CI holds a database credential, and the guard
runs no Encore CLI and no `psql`. The endpoint answers, per database, the versions Encore recorded in
`public.schema_migrations`, the highest and the dirty flag, nothing else (`{ "databases": [{ name, state, versions,
highest, dirty }] }`; Encore keeps one row, the last applied, so `versions` is that one number today). It reads with two
constant SELECTs and is `sensitive` (no header or answer in Encore traces). It accepts only `X-Deploy-Guard-Token`,
compared in constant time with the Encore secret `DeployGuardToken` (read through `readAppSecret`; no other endpoint
reads that secret or that header). Unset (or shorter than 32 characters), missing or wrong: `404`, before any database
is read. Every call writes one audit line (`audit deploy.migrations.read`: outcome, reason, database counts, revision;
never a token) to the config service's log, and every address is limited to 30 calls a minute.

**Advisory, then blocking: the one switch.** `packages/academorix/cli/src/config/ci/migration-guard.json` (`{"mode": "advisory" | "blocking"}`) in the
RELEASE being rolled out decides, for CI, the box and the hand deploy alike. A release without the file is advisory; a
file the guard cannot read is blocking.

- **advisory** (the default, and the setting today): every problem, including anything the guard cannot read (no
  token, a `404`, an unreadable `/health`) and a `DEPLOY_GUARD_BASE_URL` that is not an https origin (for example
  one with a path, such as `…/health`, or plain `http`), is printed as `WARNING (advisory; blocking mode would
  refuse)` (a GitHub annotation in Actions) and the roll goes on (exit 0). On the box, a guard or token reader that
  is not installed, or a token that cannot be read, is logged as `MIGRATION GUARD WARNING (advisory)` and the roll
  goes on.
- **blocking**: every problem REFUSES the roll (exit 1) and it fails closed: a bad `DEPLOY_GUARD_BASE_URL`, no token,
  a `404` (token unset on the environment or not matching), an unreadable `/health` or endpoint, a database the
  endpoint could not read, a dirty `schema_migrations`, a deployed revision git does not have, a migration folder it
  cannot map. On the box a guard that is not installed refuses too.
- **What stops even an advisory roll**: only the command line. The guard reads the mode before anything the deploy
  environment supplies; a wrong argument is exit 2, and `--release` naming a commit git does not have is exit 1
  whatever the mode (the mode lives in that commit, so it cannot be read; the guard never guesses one). None of the
  three callers can hit either: `backend.yml` checks the release out with full history, `deploy-backend.sh` resolves
  it with `git rev-parse` in the checkout it runs from, and `academorix-deploy` reads the mode itself and treats any
  non-zero exit as a warning in advisory mode.

**The flip to blocking** (one reviewed commit, after all of the below; CTO ruling 29 Nov 2026: only after round 3 has
landed and run ONE WEEK on staging):

1. round 3 (the roll ledger) has landed, a release with it has rolled out to staging and production, and staging has
   run with it for at least one week: every staging roll in that week logged `RECORDED ledger #…` (CI) or `LEDGER OK`
   (box), and the guard's lines show `ledger for staging-gcp: <n> record(s)` with no finding that a human could not
   explain;
2. the owner steps below are done, and the last deploy of each environment logged the guard reading every database
   (`… (safety): applied <n>` lines, no `404`, no warning other than real findings);
3. box 1 has the four files installed (below) and logged `MIGRATION GUARD OK … (mode advisory)` and `LEDGER OK`;
4. change `"mode": "advisory"` to `"mode": "blocking"` in `packages/academorix/cli/src/config/ci/migration-guard.json`, land it through review, and roll it
   out: from that release on every path refuses. Rolling back to a release from before the flip (or before the file
   existed) is advisory again, by design: the release decides.

**Owner steps (values stay with the owner; names only here).** They do not block landing; they are needed before the
guard can read anything and before the flip:

- generate one token per environment (`openssl rand -base64 32`, 32+ characters) and store it in Infisical as
  `DeployGuardToken` under `/services/backend` (dev, staging, prod; synced to Encore by `packages/academorix/cli/src/core/scripts/secrets/sync.sh`:
  dev `type:local,dev,pr`, `staging-gcp`, `production-gcp`) and, with the SAME value per environment, as
  `DEPLOY_GUARD_TOKEN` under `/ci` (synced to the GitHub Environments `dev`, `staging`, `production`; the hand deploy
  reads `<env>:/ci`) and under `/box/deploy` (staging and prod: box 1 reads it at run time through `deploy-guard-env`).
  Encore refuses to deploy a release that declares a secret with no value, so `DeployGuardToken` must exist in every
  Encore environment before this release rolls out (a throw-away value shorter than 32 characters keeps the endpoint
  closed: it answers `404`);
- the first two retire approvers (the owner and Qossai): each adds their SSH PUBLIC key line (`~/.ssh/<key>.pub`,
  Ed25519 or
  `sk-ssh-ed25519` only: an ECDSA, RSA, DSA or certificate line makes the list unusable) to
  `services/platform/config/src/modules/deploy_retire/functions/deploy-retire-approvers.ts` in one reviewed commit (round 4). A key is its canonical key
  material, the 32 bytes with the sign bit masked, so a key and its negation are one person (round 7). A public key is
  not a secret; never a private key;
- box 1 (an OWNER step: the folder is root-owned): install `packages/academorix/cli/src/core/scripts/check/migration-deploy-guard.mjs`,
  `packages/academorix/cli/src/core/scripts/check/migration-order-lib.mjs`, `packages/academorix/cli/src/core/scripts/check/migration-roll-ledger.mjs` (round 3) and
  `packages/academorix/cli/src/core/scripts/box/deploy-guard-env` (executable) into `/usr/local/lib/academorix-deploy/`, with `node` and `jq` on
  `/usr/local/bin:/usr/bin:/bin` for the `academorix-deploy` user, plus the updated `packages/academorix/cli/src/core/scripts/box/academorix-deploy`. Nothing
  else: no Encore auth key, no `encore` or `psql` for the guard, and `encore-login` is unchanged.

**Out of the threat model (notes).**

- The config service now holds a reference to every database (`deploy-databases.ts`, `SQLDatabase.named`), used only
  for the two SELECTs (a test holds it to that). Its runtime role can therefore connect to the medical and safety
  databases; restrictive RLS still applies to their tables, and the endpoint never reads one. A change to config gets
  the same review weight as one to those services.
- `encore-affected` now counts config's test as reaching every database, so a migration change anywhere also runs
  config's tests.
- The mode is read from the release, so a release can switch itself back to advisory: that is a reviewed change, and
  the merge-time gate (layer 1) still runs on it.
- On the box, the installed guard copy (not the release's) runs; reinstall it with each guard change.
- The token reaches a host named only by `DEPLOY_GUARD_BASE_URL` or Encore's own environment URL, over https, with
  redirects refused. Anyone holding the token learns migration numbers only.
- The audit line goes to the config service's log, not to an academy's audit log (the call has no tenant).
- Before the ledger's boundary (and in unrecorded ranges) the applied set is rebuilt from git: only the first-parent
  line of the release and of the deployed revision is read. A deploy of a commit on neither line is invisible there;
  above the boundary the ledger sees every recorded roll, whatever line its commit is on (round 3).
- A roll that migrated and then FAILED writes no record (by ruling). If the next successful roll carries a DIFFERENT
  file with a number that failed roll ran, neither the ledger nor git can tell: the number is in an unrecorded range
  and git's rule (the recorded number's file is the release's) applies. A human checks the Encore rollout log of the
  failed roll before re-cutting with changed migrations.
- A successful roll through a path that writes no record (Encore dashboard, `git push encore`, a writer that failed
  and was not re-run) is folded into the NEXT record's range: if it skipped a file that the next record carries, the
  ledger takes it as run by that next roll. Re-run a failed writer while its deploy serves; the other paths stay out
  of model (unchanged).
- A token holder can pre-empt the deploy path's record for the current deploy with a false file list. The writer then
  reports `OTHER content`; where git has the commit the guard uses the commit's own files and names the mismatch, and
  where it does not the false list can only add refusals or leave that roll's range to git (round 2 behaviour for
  that range, never laxer). The ledger's own table is written only by the config service; the database console stays
  the owner's.
  Side-branch commits are left out on purpose: they never rolled, and their renumbering on the way in would read as
  skips (read with them, this repository's own history gives 83 false findings; on the first-parent line, none).
- Encore records a number, not a file name. Before the ledger's boundary, when the deployed revision has no file with
  the recorded number (after a rollback), the release's file with that number is taken as the one that ran (r2); a
  recorded roll that carried another file with that number is caught by the hash rule (round 3).
- History before a migration folder moved (Window B) is not read: the move commit adds every file at once, which
  proves nothing is missing below the highest at that point.
- The guard's verdict is only as good as its last run: before the flip to blocking, advisory rolls may already have
  skipped a file. The first blocking roll judges the whole first-parent history again, so such a file is flagged then
  when the commit that skipped it is on the line.
- Window B folder moves, edits to applied migrations, deploy paths outside the repo (Encore previews, dashboard
  deploys, `git push encore`) and concurrent rolls are unchanged from round 1 (see the ACA-2851 report).

Until the flip to blocking, Lukas keeps the land order by hand (ACA-736's safety 19 lands after 22c's 15/16 and paper-consent's 17/18
have deployed; the safety-15 branches renumber before boarding).

## 8b. The Pub/Sub subscriber guard in Encore tests (ACA-2934, CTO r2 30 Nov)

`encore test` registers a subscription only when the test process imports the module that declares it, so a suite
could publish into another service and have nothing delivered (ACA-2929). Every backend test file loads
`services/scripts/test-subscriptions.setup.ts`. Before a topic's first publish in a test process, the setup file imports
the topic's subscriber modules and checks that they registered. The topic map is read from the source by
`scripts/test-subscriptions.ts`. A module that fails to import, or registers nothing, is an **offender**.

| Mode | When | What happens to an offender |
|---|---|---|
| **report** (default) | the fast gate, trains, every `backend.yml` run, a local `encore test` | It is printed as a warning (`ACA-2934 subscriber guard (report mode, not failing)`). The publish goes on as before, and no test fails. |
| **fail** | `ACA_2934_SUBSCRIBER_GUARD=fail`, set by the nightly full suite only | The publish throws, and the test that published fails in `afterEach`, even when the caller swallowed the error. |

Both modes write the run's list to `services/.test-subscriptions-report.json` (git-ignored) at the end of the run.
`scripts/test-subscriptions.global.ts` writes it, and the run also prints a one-line summary. The list has one row per
offender: `topic`, `module`, `problem` (`import-failed` or `not-registered`) and every `testFiles` entry that hit it.
The file is written even when it is empty, so `"offenders": []` is the evidence for the flip below. A sharded run
writes one list per shard checkout. Read them together.

**Where fail mode is set.** The nightly full suite runs on the build box, outside this repository. No GitHub workflow
sets fail mode: `backend.yml` has no nightly schedule, and its full runs (pull requests into main, pushes to main and
integrate) are merge and deploy gates, so they stay in report mode. The repository side of the nightly is
`packages/academorix/cli/src/core/scripts/box/nightly-encore-shard.sh` (ACA-2934 r3). It runs one shard:

```bash
packages/academorix/cli/src/core/scripts/box/nightly-encore-shard.sh [--dry-run] [--worktree DIR] <i/n> <OUT> [-- <prefix…>]
```

It runs `ACA_2934_SUBSCRIBER_GUARD=fail VITEST_SHARD="<i/n>" <prefix…> encore test` in the checkout's `services`
folder. The prefix is optional and comes from the caller: on box 1 it is `/usr/local/bin/box-heavy -- mise exec --`.
It then copies that shard's `services/.test-subscriptions-report.json` to `<OUT>/subscriber-guard-<i>.json` and
exits with `encore test`'s exit code. A list older than the run is stale and is not copied. A missing list is a
warning, not a new failure. OUT must be an absolute path other than `/`, with no `.` or `..` parts. The script never
deletes anything. `--dry-run` prints the command and the copy and runs neither.
`packages/academorix/cli/__tests__/box/nightly-encore-shard.test.mjs` tests it with a fake `encore` (it runs in `secrets-doctor.yml` with the
other `packages/academorix/cli/src/core/scripts/box` tests).

**The owner's one-time change on box 1.** `/usr/local/bin/box-nightly-suite` is root-owned, so the owner makes this
change once. In `run_shard`, the shard's `encore test` line becomes a call to the script in that shard's own checkout.
`$wt`, `$i` and `$OUT` are the runner's own variables, and the runner has already done `mkdir -p "$OUT"` and
`cd "$wt/services"`:

```diff
-    VITEST_SHARD="$i/4" /usr/local/bin/box-heavy -- mise exec -- encore test
+    "$wt/packages/academorix/cli/src/core/scripts/box/nightly-encore-shard.sh" "$i/4" "$OUT" -- /usr/local/bin/box-heavy -- mise exec --
```

The next line, `rc=$?`, still reads the shard's exit code, because the script exits with `encore test`'s code. The four
lists then sit next to the shard logs in `/work/state/baseline/<sha>/subscriber-guard-{1..4}.json`, after each shard
worktree is removed. A checkout from before this change has no script, so the change goes in only once the script
has landed on the base the nightly runs. The stack-top nightly (`encore-only.sh`) calls the same script per shard
when it is recreated.

**Flipping the default to fail.** The CTO's plan is to fix the offenders first, then flip:

1. Fix each offender in the nightly's list. Usually the module imports something that is not ready yet in that test
   process (a circular import), or it declares its `Subscription` behind a condition. Never loosen a test to get rid
   of a row.
2. Wait for one nightly full suite (every shard) whose report has `"offenders": []`. Check the latest report-mode
   CI runs too.
3. In `services/scripts/test-subscriptions.ts`, change `guardMode()` so that an unset variable means `fail`. Keep
   `ACA_2934_SUBSCRIBER_GUARD=report` as the way back for one run. Update the `guardMode` tests in
   `scripts/test-subscriptions.test.ts`, this section and the file header. Commit with `Refs: ACA-2934`.
4. The nightly's `ACA_2934_SUBSCRIBER_GUARD=fail` then does nothing, and can stay or go.


A branch's generated files go stale the moment another lane lands first, and merging a generated file by hand is
how a stale or half-merged one reaches the base. **After you merge the base into a branch, and before its pull
request, run one command:**

```bash
pnpm academorix gen landing                  # write every generated file, then run each generator's own check
pnpm academorix gen landing --check-only     # write nothing: what CI would say
pnpm academorix gen landing --list           # the generators, their write and check commands
pnpm academorix gen landing --only ids,i18n --skip client --include theming --offline --no-install --no-heavy-wrap --json
```

What it does, in order: `pnpm install --frozen-lockfile` (verifies the lockfile; it never edits it: a stale lockfile
is reported and fixed with a plain `pnpm install` on the branch), then each generator's write and its check, then
the migration-number check (the PR 904 gate). It prints which files changed, per generator and in total. **It never
commits or pushes:** read the list, then commit the files by path as `chore: regenerate for landing`.

| Generator | Writes | Check it runs |
| --- | --- | --- |
| `ids` | domain `generated/id-types.ts` | `id-types.mjs --check` |
| `client` | api `generated/encore-client.ts` (needs the Encore CLI; skipped where it is missing) | `gen-client.mjs --check` |
| `contract`, `hooks` | api `generated/` (fixtures, hooks) | `gen:contract:check`, `gen:hooks:check` |
| `settings` | api `generated/settings.ts` | `settings:gen:check` |
| `inventory` | `apps/e2e/src/__tests__/api/inventory.json` | `api-inventory.mjs --check` |
| `actions`, `events`, `measures`, `addons`, `privacy` | `apps/academorix/docs/src/internal/api/*.json`, `apps/academorix/docs/src/internal/privacy/field-classes.json`, `backend-events.md` | each script's `--check` |
| `guides` | domain `generated/guide-manifest.ts` | `guide-anchors-gen.mjs --check` |
| `i18n` | `locales/oversight-coverage.json` | `@academorix/i18n check` (catalogue keys, ICU arguments, hard-coded strings) |
| `help` | the assistant's `generated/help-corpus.ts` | `help-corpus:gen --check` |
| `oversight` | `apps/academorix/docs/src/internal/specs/oversight-api.*` | `gen:spec:check` |
| `mobile` | `apps/academorix/docs/src/internal/specs/050-mobile-e2e/inventory.generated.md` | route and tour inventory `--check` |
| `theming` (only with `--include theming`: theme files, HIGH RISK) | `theming css/*.css` | the theming tests |

The heavy generators (`client`, `contract`, `hooks`, `inventory`) run through `box-heavy` on the build box (it
queues; `--no-heavy-wrap` turns that off). The authored locale files (`en.json`, `ar.json`, `ru.json`, the beta
languages) are not generated: a conflict in them is resolved by a person, then `i18n` checks the result. The
registry lives in `packages/academorix/cli/src/core/scripts/merge/regen-landing.script.mjs`; its test fails when a generator points at a script, a
package script or a generated file that no longer exists, so add a new generator there when you add one to the repo.
Exit code: 1 when a check fails or the lockfile is stale.

## 10. The merge queue into development (Mergify)

`.mergify.yml` at the repository root defines one queue, `development`. Mergify reads the file from the
default branch, which is `development` (owner, 25 Nov). It never merges into `staging` or `main`: no rule
names them. `staging` moves by the box's fast-forward and `main` by the owner's promotion.

**Entering the queue.** A pull request into `development` is queued when all of these hold:

- it carries the label `queue`;
- it is not a draft and has no conflict;
- its head SHA has a successful `box-green` commit status. The build box posts it after every suite passed on
  box 1 within the known-red bars. This is the guard, the entry gate.

No GitHub-hosted check is a condition (owner, 26 Nov: no hosted rerun), so nothing in the queue waits on a hosted
runner. Mergify never approves, labels or retries on its own.

**Batches.** Up to 10 queued pull requests go together, after at most 10 minutes of waiting, on one temporary
draft pull request (`mergify/merge-queue/*`). The box tests that batch head and posts `box-green` on it, one
box-green per batch. Mergify then merges each pull request with a merge commit. If no `box-green` arrives within 3
hours, Mergify takes the batch out of the queue and nothing merges. A failing batch is split to find the pull
request that broke it. The label `pilot-critical` moves a pull request to the front.

**Taking a pull request out.** Remove the label `queue`, or comment `@mergifyio dequeue`.

**Before it works (owner and build lane).**

1. The owner installs the Mergify GitHub App on the `academorix` organization, for this repository only. Mergify
   ignores the file until then.
2. The owner checks that the plan covers us. Mergify's Free plan covers up to 5 active contributors on a private
   repository. Check on the Mergify dashboard that batching (`batch_size`) and priorities are in the plan we are on.
3. The build lane makes the box post the `box-green` commit status (context `box-green`, state `success` or
   `failure`) on a pull request's head SHA and on each batch's draft pull request. Today the box writes
   `box-green-status.tsv` and Lukas's relay posts it (box 1's own login cannot post a status). The deploys' status
   `box-gate/green` (CI trim t5) goes the same way, from `box-gate-status.tsv` (§0).

## Production approval

Production never changes without the owner's explicit yes. The repository is private and the plan has no
GitHub Environment "required reviewers" (that needs GitHub Enterprise), so a job with
`environment: production` would otherwise run unattended. Instead, every production deploy job `needs:` a
job named `approve-production` that calls `.github/workflows/approve-production.yml`. That workflow opens
an issue and waits for an approver's comment. Its logic and tests are `packages/academorix/cli/src/core/scripts/ci/production-approval.script.mjs`
and `packages/academorix/cli/__tests__/ci/production-approval.test.mjs`.

**e2e before a promotion (CI trim t3, CTO 1 Dec, FIG-88).** `e2e.yml` no longer starts on a pull request or a push.
Before the owner merges a pull request into `main` (the change that later reaches production), Lukas dispatches
`e2e` once on that pull request's head (`gh workflow run e2e.yml --ref <head branch>`) and gives the owner the run's
link and result. No deploy job needs `e2e`, so a deploy never waits for it: the owner reads its result before the
merge. The run uses our self-hosted runners only (t4 + t5, §6a), so it costs no hosted minutes. Every production
deploy also needs the box gate on the exact commit it ships (`box-gate/green`, §0), checked before the approval issue
is answered.

### What is gated

| Workflow | Production path | Gated job(s) |
| --- | --- | --- |
| `backend.yml` | Run workflow, `env` = `prod` (also `packages/academorix/cli/src/core/scripts/deploy/rollback-backend.sh prod <sha>`) | `deploy` |
| `frontends.yml` | Run workflow, `env` = `prod` (any `target`) | `deploy` |
| `release.yml` | Run workflow on `main` with `mobile` ticked (EAS Build + Submit, production profile) | `mobile-build` |
| `desktop-release.yml` | Push a `desktop-v*` tag, or Run workflow with `channel` = `production` | `build`, `publish` |
| `infra-platform.yml` (branch `feat/infra-platform`) | Push to `main` / `action=deploy` after staging | `deploy-production`, once adopted (below) |
| ~~`video-worker.yml`~~ | RETIRED 27 Nov 2026 (Vision runs on GCP): the workflow is now `video-worker-tests`, pytest only, no production path; owner clean-up in `apps/academorix/docs/src/internal/runbooks/video-worker.md` | none |

Staging runs never wait. Not covered, because it does not run in GitHub Actions: the EAS workflow
`apps/academorix/mobile/.eas/workflows/production.yml` (started from the EAS CLI or dashboard by a human), the local
scripts (`mobile-release.sh`, `rollback-frontends.sh`) and the dashboards of Encore, Cloudflare and the stores.

### How to approve

1. A production run opens an issue titled **Approve production: `<workflow>` `<sha>` `<what>`**, labelled
   `production-approval` and assigned to the approvers (GitHub notifies you). It shows the run link, the
   commit, who started it, the deadline, the compare link and the commits since the last approved
   production deploy of the same workflow (a rollback says which commits it removes).
2. Read it. Then comment **exactly** `/approve` or `/deny`, nothing else in the comment.
3. `/approve`: the gate comments, closes the issue and the deploy job starts. `/deny`: it closes the issue,
   the run fails and nothing changes. No answer within 60 minutes (the poll stops at 55, or earlier with the
   caller's `timeout-minutes`) is a no: the issue closes with "Expired after 60 minutes without /approve; start
   the deploy again." and the deploy jobs don't run. Cancelling the run closes the issue too.

Only these answers count: a new, never-edited comment that is exactly the command, from a person whose login
is in `PRODUCTION_APPROVERS` **and** who is a repository admin at that moment. Everything else is ignored:
bots, `github-actions`, GitHub Apps, people not on the list, admins not on the list, listed people without
admin, edited comments (the gate replies once saying why, so post a fresh comment), and answers after the
deadline. The first answer that counts wins.

The gate polls every 30 seconds, so the deploy starts within about a minute of `/approve`. The wait is one
job on `ubuntu-latest` of at most 60 minutes (ACA-2115, CTO ruling 23 Nov: whether a waiting hosted job is
billed isn't documented, so a request costs at most about 60 hosted minutes). It never runs on a self-hosted
box, and no variable moves it. Missed the hour? Start the deploy again: it opens a new request.

**No re-run in production (ACA-3968).** A re-run keeps the earlier jobs' results, the owner's approval among them.
So every production deploy job (backend `deploy` and frontends `deploy` / `edge` on env prod, desktop-release
`build` / `publish` on the production channel, infra-platform `deploy-production`, release `mobile-build`) starts
with a step that refuses any `github.run_attempt` but 1, and each caller passes
`first-attempt-only: true` to `approve-production.yml`, whose jobs refuse a re-run too. "Re-run failed jobs" and
"Re-run all jobs" both stop at that step. To repeat a production deploy, start a new run: it opens a new request
and waits for a fresh `/approve`. Staging and dev runs may still be re-run.
`packages/academorix/cli/__tests__/ci/production-first-attempt.test.mjs` pins this per workflow.

### Who may approve, and adding an approver

The approvers are the repository variable **`PRODUCTION_APPROVERS`**: comma-separated GitHub logins, for
example `owner-login` or `owner-login,second-login`. Each must also have the **Admin** role on the repository.
If the variable is empty, every production run fails at "ask for approval" and nothing deploys.

To add an approver: GitHub → `academorix/academorix-legacy` → Settings → Collaborators and teams → give the
person the Admin role; then Settings → Secrets and variables → Actions → Variables → `PRODUCTION_APPROVERS`
→ Edit → append `,<their-login>` → Update variable. To remove one, delete the login from the variable (the
gate also ignores anyone who loses Admin).

### Keeping it a real gate

The gate is a workflow in this repository, so it is only as strong as the rules around it:

- **Approve as a person, from a login no agent or automation can use.** The gate cannot tell a person from
  a script holding the same login's token. Agents never comment `/approve` or `/deny` (AGENTS.md rule 9),
  but if the agents' `gh` login is also an approver, the gate rests on that promise alone. Use a personal
  login as the approver, and give agents a different account without Admin.
- **Keep write access tight.** Anyone with write access can change workflows on a branch. What stops an
  edited copy of the gate from deploying is the Environment branch policy: keep `production` and
  `mobile-production` limited to `main`, keep `desktop-production` limited to `main` and the `desktop-v*`
  tag pattern, protect `main` (pull request + review) and restrict who can create `desktop-v*` tags
  (Settings → Rules → Rulesets → New tag ruleset). Keep `environment:` on every deploy job: it holds the
  secrets and that branch policy.
- **Admin alone is not enough.** An approver must be in `PRODUCTION_APPROVERS` and an admin; granting
  Admin to someone does not let them approve.

### Owner setup (once)

1. Settings → Secrets and variables → Actions → Variables → New repository variable →
   Name `PRODUCTION_APPROVERS`, Value your personal GitHub login → Add variable.
2. Check that login has the Admin role (Settings → Collaborators and teams).
3. Settings → Environments → `production`, `mobile-production`, `desktop-production` → Deployment branches and
   tags → Selected branches and tags → `main` only (`desktop-production`: `main` and tag `desktop-v*`).
4. Review who has Write or higher under Collaborators and teams; remove anyone who does not need it.

### Adding the gate to another production job

```yaml
jobs:
  approve-production:
    if: <only when this run targets production>
    uses: ./.github/workflows/approve-production.yml
    permissions:
      contents: read
      issues: write
    with:
      what: infra-platform → AWS production stacks   # shown in the issue
      # sha: ${{ inputs.sha }}   optional: the commit that goes live (default github.sha)
      # track: console           optional: separate history inside one workflow
      # timeout-minutes: 30      optional: default and maximum 55

  deploy-production:
    needs: [deploy-staging, approve-production]
    environment: production
```

If the deploy job's `if:` uses `always()` or `!cancelled()` (to run past a skipped job), it must also test
`needs.approve-production.result == 'success'`, or it runs past a denied gate. `infra-platform.yml` on
`feat/infra-platform` adopts it by adding exactly the `approve-production` job above (with `needs:
[deploy-staging]`, so the owner is asked once staging is green) and adding `approve-production` to
`deploy-production`'s `needs`. Its nightly drift job queues deploy runs; each one opens an approval issue.

## Content import (the landing's Sanity dataset)

The landing reads every word from Sanity (project `8h1qe8ww`, dataset `production`); the repo's content under
`apps/academorix/landing/src/constants/marketing/content/` is the snapshot the seed turns into change sets
(`pnpm --filter @academorix/cms seed` writes `apps/academorix/cms/seed/change-*.ndjson`; the files are not committed).
Writing to the dataset is a deploy, so it runs only through `.github/workflows/content-import.yml` (ACA-2108):

1. Actions → content-import → Run workflow, branch `main`, input `file` = the change set's file name (for example
   `change-legal-v1.ndjson`).
2. The `plan` job (hosted, no secret) writes the change sets from the commit and lists every document the import
   will **replace** (id, type, language) in the run summary. The "Approve production" issue that follows names the
   file, a short form of that list and a link to the full one: read it, then `/approve` within 60 minutes.
3. The import job (GitHub-hosted, `production` environment) writes the change sets again from the same commit and
   stops unless the file is byte for byte the approved one (sha256), runs `sanity dataset import … --replace`, then
   fetches each id back and fails unless the dataset holds exactly the file's content. The GROQ webhook
   revalidates the pages.
4. If the import job fails, do not use "Re-run failed jobs": a re-run would import on the earlier `/approve`, so the
   import job stops on any run attempt after the first. Start a new content-import run (step 1); it plans again and
   needs a fresh `/approve` (ACA-2150).

`--replace` discards Studio edits made to those documents since the last import: compare the live document first
if anyone edits content in the Studio. The token is the `production` environment secret `SANITY_WRITE_TOKEN`
(a write token for the production dataset, or a project robot token with the Editor role if the plan can't scope
one to a dataset), set by the owner through Infisical and the repository's sync scripts; it is never printed.

## Content import order (Sanity change sets)

Import `change-legal-v1.ndjson` before `change-founding-v1.ndjson`: both replace `page-pricing` and its twins, and the
reverse order brings back the pricing page from before the founding offer. Or regenerate the founding set with
`pnpm --filter @academorix/cms seed` after ACA-2108 lands. The full note is in `apps/academorix/cms/README.md`.
