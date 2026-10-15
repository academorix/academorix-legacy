# Self-hosted GitHub runner (backlog 13.13)

Goal: a hosted-minutes or billing block (`startup_failure`, 13.14) must not stop CI. One small always-on Linux VM
(not a laptop) runs the jobs. Names only here, never values.

## What the repo already does

`backend.yml`, `api-e2e.yml` and `release.yml` use `runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}`.
Set the repository variable `CI_RUNNER` to `self-hosted` (or a label list is not supported by this form; use one
label, e.g. `academorix-ci`) to move them; delete the variable to go back to GitHub-hosted runners.
The `ci.yml` gate calls the platform's reusable workflow `figentra/enterprise-ci-cd/.github/workflows/gate.yml@v1`,
which picks its own runner: ask the platform to expose a `runs_on` input before relying on this for the gate.

## Owner steps (VM, token)

1. VM: Ubuntu 24.04, 4 vCPU / 16 GB / 100 GB disk (Encore tests run Postgres in Docker), Docker installed, a
   non-root `runner` user in the `docker` group, outbound HTTPS only, no inbound ports.
2. GitHub: org `figentra` → Settings → Actions → Runners → New self-hosted runner (Linux x64). Copy the
   registration command; the token is short-lived and typed by you on the VM, never stored in the repo.
3. On the VM, as `runner`: run the downloaded `config.sh` with `--labels academorix-ci --ephemeral=false`, then
   `sudo ./svc.sh install runner && sudo ./svc.sh start`.
4. Tools the jobs expect: Node 22 + pnpm via `actions/setup-node` (no preinstall needed), Docker, git, and the
   Encore CLI installed by the workflow. Secrets stay in Infisical `/ci` via OIDC, nothing on the VM.
5. Repo → Settings → Secrets and variables → Actions → Variables → `CI_RUNNER` = `academorix-ci`.

## Safety

Restrict the runner group to this repository and require approval for fork PR workflows, a self-hosted runner
executes whatever the workflow says. Patch the VM monthly. Wipe `_work/` if disk passes 80 %.
