# Box 1 frontends deploy

`academorix-deploy frontends-staging-launch <sha> <target>` (and `frontends-production-launch`) gates the run and
then starts the frontends wrapper, `tools/box/academorix-deploy-frontends`, installed as
`/usr/local/lib/academorix-deploy/academorix-deploy-frontends`. The wrapper is in git (ACA-2864). It used to be a
root-owned file outside git that ran its own build and wrangler steps, so a new target in
`tools/scripts/deploy-frontends.sh` (Oversight, the edge route step) never ran on the box. Now the wrapper only
checks the sha out and calls that script, so the box and `frontends.yml` run the same steps.

## What runs

| Target       | Runs                                                                         | Environments   |
| ------------ | ---------------------------------------------------------------------------- | -------------- |
| `all`        | `deploy-frontends.sh <env> all`, then `<env> sites`                          | staging, prod  |
| `sites`      | `deploy-frontends.sh <env> sites`                                            | staging, prod  |
| `oversight`  | `deploy-frontends.sh staging oversight`                                      | staging only   |
| `edge`       | `deploy-frontends.sh staging edge` (bindings check, deploy, route step)      | staging only   |
| `everything` | `all`, `sites`, then `edge` (Oversight is deployed before the edge)          | staging only   |
| `seed`       | `tools/scripts/seed-env.sh staging-gcp`                                      | staging only   |

`all` on staging covers the console, the ops console, Oversight, the landing, the help centre, the host routes and
the academy websites. `everything` adds the edge and its route step (check-only first, then the real run).
Production has no Oversight (off until the owner turns it on) and no edge here: its edge goes through
`frontends.yml` behind the owner's approval, so the wrapper refuses `oversight`, `edge` and `everything` there.

Each `deploy-frontends.sh` run is its own step: a failed `all` does not hold back `sites`. The wrapper ends with
the first non-zero rc.

## Dry run

```bash
sudo -u academorix-deploy /usr/local/bin/academorix-deploy frontends-staging-launch <sha> everything --dry-run
```

Runs every gate, checks the sha out and lists the steps `deploy-frontends.sh` would take (its `--plan`). No install,
no key read, nothing deployed. It also says whether the two settings files are there.

## Log lines

`/work/state/deploy/staging.log` (and the terminal): `<time> <user> frontends[<env>] …`: `plan`, the `note` when
the public keys file is absent, `install all`, `deploy-frontends <env> <all|sites|oversight>` or
`edge wrangler deploy (staging)`, `<step> rc=<n>`, `end <sha> rc=<n>`. The step output also goes to
`/work/state/deploy/fe-deploy.log`, the install output to `/work/state/deploy/fe-install.log`. The gate lines
(`GATES OK`, `BACKEND OK`) are the deploy tool's, printed before it starts the wrapper.

## Settings files (owner places them)

In `/etc/academorix-deploy/`. The wrapper parses them (it never executes them) and never prints, logs or passes a
value on a command line.

- `frontends-<env>.env` (`staging`, `prod`): `NAME=value` lines. `CLOUDFLARE_API_TOKEN` is required. Optional:
  `CLOUDFLARE_ACCOUNT_ID`, `CF_ACCESS_AUD`, the optional public keys `deploy-frontends.sh` lists, and for `seed`
  `SEED_KEY` and `SEED_API_URL`. Owner `academorix-deploy`, mode `0400`: a file open to other users is refused.
  Names that steer the shell, git, node, pnpm or Infisical (`PATH`, `NODE_OPTIONS`, `GIT_*`, `INFISICAL_*` …) are
  refused.
- `public-build-<env>.env`: optional, `VITE_*` and `NEXT_PUBLIC_*` lines only. Absent means the build has none of
  the optional public keys (Sentry, Google sign-in, analytics); the wrapper logs a note.

The wrapper starts from an empty environment and runs `pnpm install` with no key in it; the keys reach only
`deploy-frontends.sh` (as `DEPLOY_SECRETS_IN_ENV=1`: no Infisical call, no typed-commit prompt, the deploy tool's
gates are the approval).

## Install (owner, once)

Keeps the old file as `academorix-deploy-frontends.before-git`, then installs the wrapper from the deployed checkout.
Roll back by copying `.before-git` back over it.

```bash
cd /work/state/deploy/wt-frontends && sudo -u academorix-deploy git -c safe.directory=/work/git/academorix.git fetch -q origin && sudo -u academorix-deploy git checkout -q --detach <sha of the landed commit> && sudo cp -p /usr/local/lib/academorix-deploy/academorix-deploy-frontends /usr/local/lib/academorix-deploy/academorix-deploy-frontends.before-git && sudo install -m 0755 tools/box/academorix-deploy-frontends /usr/local/lib/academorix-deploy/academorix-deploy-frontends
```

Then place the two settings files, and run the dry run above.

## Tests

`node --test tools/box/academorix-deploy-frontends.test.mjs tools/scripts/deploy-frontends.test.mjs` (Linux: the
wrapper needs `flock` and GNU `stat`, like the deploy tool). They use stubs and a throwaway hub: no Cloudflare call.
