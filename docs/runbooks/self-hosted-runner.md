# Self-hosted GitHub runners (the ci-box EC2 boxes)

> **Not used by CI since 2026-11-10.** Every workflow now runs on GitHub-hosted runners (`ubuntu-latest`, or the
> larger runner named in the repository variable `CI_RUNNER`), and the licence tokens come from the repository's
> Actions secrets. This page is kept as the record of the boxes until the owner retires them.

CI runs on our own four EC2 boxes (the same ones `ci-box` drives), registered as repository runners
`academorix-box-1` … `-4` with the labels `self-hosted, linux, x64, academorix-box`. Names only here,
never values.

| Box | Instance | Region | Lifecycle | Idle-stop |
| --- | --- | --- | --- | --- |
| 1 | i-0e232f3031626f61d | eu-west-1 | on-demand | **off** (always on) |
| 2 | i-0a566169224b42f29 | eu-west-1 | spot | on (60 idle min) — overflow |
| 3 | i-00c057396032e0899 | eu-central-1 | on-demand | **off** (always on) |
| 4 | i-040200554fcf1ba73 | eu-central-1 | spot | on (60 idle min) — overflow |

All c7i.2xlarge (8 vCPU / 16 GB), 150 GB gp3. Boxes 1 and 3 always on ≈ **$612 / month**
(eu-west-1 $0.383/h → $280 + eu-central-1 $0.407/h → $297, + ~$28 EBS + ~$7 public IPv4).
Spot boxes 2 and 4 cost only while `ci-box` has them started (it starts them on demand; a stopped box's
runner is offline and GitHub just queues on the others).

## What runs where

| Workflow | Job | Runner |
| --- | --- | --- |
| `ci.yml` (PR + push to main) | verify: format, lint, typecheck, build, tests (not the Encore suite) | boxes |
| `backend.yml` (PR + push to main, `services/` `packages/`) | encore test | boxes |
| | Encore rollout (staging on main; prod = `workflow_dispatch` env=prod, Environment `production`) | ubuntu-latest (API calls only) |
| `api-e2e.yml` (PR) | encore run + API sweeps | boxes |
| `frontends.yml` (push to main → staging; dispatch → prod in `production`) | console + landing build and deploy | boxes |
| `release.yml` | changesets; EAS only on `workflow_dispatch` with `mobile` | ubuntu-latest |

## How the box is shared

- **One job per box.** Each runner job takes the box-wide lock `/tmp/ci-exclusive` (the one
  `exclusive.sh` / `ci-box run` use) in its job-started hook and releases it in its job-completed hook.
  The lock is held under the job's `Runner.Worker` pid, so a crashed job's lock goes stale by itself.
  A runner job waits ("waiting for the box lock") while a `ci-box run` job holds it, and vice versa.
- **Tokens.** The runner service reads `~/.ci-env` (HeroUI / Uniwind licence tokens, put there by
  `ci-box put-env`) as a systemd `EnvironmentFile`; restart the service after `put-env`.
  Every other secret comes from Infisical `/ci` via OIDC (`.github/actions/vault-secrets`).
- **Tools.** Docker (Encore test databases) and the Encore CLI (`~/.encore/bin`, on the runner's PATH)
  are on the box; Node and pnpm come from `actions/setup-node` / `pnpm/action-setup`. Playwright's
  Chromium (the pitch build renders social previews) is installed per box for the repo's version:
  `npx -y playwright@<version in pnpm-lock.yaml> install --with-deps chromium`; redo it after a bump.

## Install or refresh a runner

`tools/ci/runner-setup.sh` (runs on the box; the registration token goes in on stdin only):

```bash
K=~/.ssh/academorix-ci.pem; h=$(ci-box -b N ip)
scp -i $K tools/ci/runner-setup.sh ubuntu@$h:
gh api -X POST repos/figentra/academorix/actions/runners/registration-token --jq .token \
  | ssh -i $K ubuntu@$h 'bash runner-setup.sh academorix-box-N 2.338.0'
```

Always-on: `sudo mv /etc/cron.d/idle-stop /etc/cron.d/idle-stop.disabled` (cron skips names with a dot);
undo with the reverse `mv`. Service: `sudo systemctl status 'actions.runner.figentra-academorix.*'`.

## Safety

The repository is private and the runners are repository-scoped; a runner executes whatever a workflow
in this repo says, so review workflow changes like code. Wipe `~/actions-runner/_work` if the disk
passes 80 %.
