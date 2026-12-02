# Box 1 frontends deploy

`academorix-deploy frontends-staging-launch <sha> <target>` (and `frontends-production-launch`) gates the run and
then starts the frontends wrapper, `packages/academorix/cli/src/core/scripts/box/academorix-deploy-frontends`, installed as
`/usr/local/lib/academorix-deploy/academorix-deploy-frontends`. The wrapper is in git (ACA-2864). It used to be a
root-owned file outside git that ran its own build and wrangler steps, so a new target in
`packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh` (Oversight, the edge route step) never ran on the box. Now the wrapper only
checks the sha out, reads its keys from Infisical and calls that script, so the box and `frontends.yml` run the same
steps.

## What runs

| Target       | Runs                                                                         | Environments   |
| ------------ | ---------------------------------------------------------------------------- | -------------- |
| `all`        | `deploy-frontends.sh <env> all`, then `<env> sites`                          | staging, prod  |
| `sites`      | `deploy-frontends.sh <env> sites`                                            | staging, prod  |
| `oversight`  | `deploy-frontends.sh staging oversight`                                      | staging only   |
| `edge`       | `deploy-frontends.sh <env> edge`: staging bindings check, deploy, route step; prod bindings check and deploy only, **no route step** | staging, prod |
| `everything` | `all`, `sites`, then `edge` (Oversight is deployed before the edge)          | staging only   |
| `seed`       | `packages/academorix/cli/src/core/scripts/deploy/seed-env.sh staging-gcp`                                      | staging only   |
| `frontends-only` | staging: `all`, `sites`, then `edge`; prod: `all`, then `sites`. **Without a backend deploy**, once the API gate passes (deploy split, below) | staging; prod only while its switch is on, with the owner's approval marker |
| `edge-maintenance` | `deploy-frontends.sh prod edge` alone, **without a matching backend**, behind the owner's approval marker (deploy split, below) | prod only |

`all` on staging covers Venue, the console, the ops console, Oversight, the landing, the help centre, the host routes and
the academy websites. Venue (ADR 0079, ACA-2653 R4) is its own Worker with no host (`academorix-venue`, `-staging`,
`-staging-aws`, `-dev`); the console Worker forwards `/venue` and `/venue/*` to it by service binding, so `all` deploys it
**before** the console, and a console deployed alone (`deploy-frontends.sh <env> console`) fails at Cloudflare when that
env's Venue Worker does not exist yet. `deploy-frontends.sh <env> venue` deploys it alone (not in previews). It never carries the edge (CTO ruling, 29 Nov): `everything` adds the edge and its route step
(check-only first, then the real run).

Production has no Oversight (off until the owner turns it on). Its edge is **deploy only** (CTO ruling, 29 Nov):
`prod edge` checks that every bound Worker exists and deploys the top-level `academorix-edge` Worker (its `routes`
are empty), then stops. No route command runs, check-only or real: production's routes move one host at a time
through `frontends.yml` behind the owner's approval (ACA-2088 step 4), and `deploy-frontends.sh` has no production
route step at all. `prod edge` passes the same gates as every production target (the deploy tool's launch-tip,
quick-check, region and backend checks, then the wrapper's lock check). The wrapper refuses `oversight`,
`everything` and `seed` on production. `seed-review` is not a target any more (production is never seeded).

Each `deploy-frontends.sh` run is its own step: a failed `all` does not hold back `sites`. The wrapper ends with
the first non-zero rc.

## Deploy split: `frontends-only` (staging) and `edge-maintenance` (production)

Owner yes "split" (FIG-88, 30 Nov 2026; ACA-2928): maintenance mode must reach staging even while Google Cloud (the
backend) is down. Every front-end target waits for the backend-match guard (the environment's last successful backend
rollout must be the sha), except these two, each behind its own gate. `academorix-deploy` holds the gates
(`packages/academorix/cli/__tests__/box/academorix-deploy.test.mjs`); the wrapper only maps them to steps.

`sudo -u academorix-deploy /usr/local/bin/academorix-deploy frontends-staging-launch <sha> frontends-only [--dry-run]`

- Deploys every Cloudflare front end and the edge Worker (the same steps as `everything`).
- Still needs `/work/state/quickcheck-ok/<sha>` for that exact sha and the tip of a hub branch `launch/*`.
- **The API-compatibility gate must pass** (w2, below) against the `staging-gcp` backend deployed now. Manual runs
  and staging-autodeploy (its `launch/staging-auto-*` branches) may both use it: the autodeploy when, and only when,
  the gate passes.
- Logs `FRONTENDS-ONLY WARNING …` when the front ends are ahead of (or off the line of) the last successful
  `staging-gcp` rollout. Logs one `AUDIT deploy-split target=frontends-only env=staging-gcp sha=… by=<sudo user>
  branch=… backend=… quickcheck=… via=<manual|autodeploy> api_gate=ok` line (the time is the line's own). No secret.

`sudo -u academorix-deploy /usr/local/bin/academorix-deploy frontends-production-launch <sha> frontends-only [--dry-run]`

- **Off** until `/etc/academorix-deploy/production-frontends-only` exists (the switch; its content is not read). Lukas
  places it only after the gate is verified on staging. While it is absent the run is refused, as in w1: production
  front ends stay locked to their backend version.
- With the switch on: every production gate (launch tip, quick check, Doha region), then the API gate against the
  `production-gcp` backend, then the owner's approval marker `<sha>.frontends-only` (the same format and rules as
  edge-maintenance's below, with `target=frontends-only`). The gate runs first: a refused gate never uses an approval.
- Deploys `all`, then `sites` (never the edge: that is `edge-maintenance`). One `AUDIT … api_gate=ok approval=#<n>`
  line.

### The API-compatibility gate (w2, CTO 30 Nov, FIG-88)

- **Stored at every backend deploy.** After each successful backend rollout, `academorix-deploy` stores that
  release's `apps/e2e/src/__tests__/api/inventory.json` (every endpoint, method, path, request and response shape) as
  `/work/state/deploy/api-inventory/<staging-gcp|production-gcp>/<sha>.json` (line `API INVENTORY stored env=… sha=…
  endpoints=… sha256=…`). A backend rolled before this was installed has none: store it once with
  `sudo -u academorix-deploy /usr/local/bin/academorix-deploy store-api-inventory <sha> <staging-gcp|production-gcp>`,
  which works only when `<sha>` is that environment's last successful rollout in the deploy log.
- **Checked before every `frontends-only`.** The installed gate (`/usr/local/lib/academorix-deploy/api-compat-gate.mjs`,
  a copy of `packages/academorix/cli/src/core/scripts/check/api-compat-gate.mjs`) compares every call the generated client
  (`packages/academorix/api/src/core/generated/academorix-client.ts`) at `<sha>` makes, with the request and response shape
  of the release's own inventory, against the stored inventory of the deployed backend. Pure additions on the API side
  are fine. Anything missing or changed refuses, one `API GATE   <METHOD> <path> (<service.endpoint>): <what differs>`
  line per call. No recorded backend, no stored inventory, no installed gate or an unreadable file refuses too
  (fail closed).
- **Release gate for the apps.** `academorix-mobile-build` runs the same gate (`live` mode: the API's `GET /health`
  names the commit it serves; both inventories come from the hub) before a `production` build against production and
  a `staging` build against staging, exit 5 when refused. `release.yml` (EAS Build production) and
  `desktop-release.yml` (publish) run it in CI the same way.

### The gate in the other direction, and rollbacks (w3, owner "sort all cases", CTO 30 Nov, FIG-88)

The rule for every case (what may deploy alone, in what order, which gate, which approval) is
`apps/academorix/docs/src/internal/standards/deploy-cases.md`. The box tools hold these parts of it:

- **Every backend roll is checked against the deployed clients.** Before a `staging`, `staging-launch` or
  `production-launch` roll (a dry run too), the installed gate (`backend` mode) compares the target's inventory with
  the call list of every client deployed in that environment: the web front ends (from the frontends wrapper's step
  lines in the deploy log: each app step's last `rc=0` sha, plus any sha whose run of it failed since) and each
  supported mobile version. A backend that removes or changes a call one of them makes is refused, one
  `BACKEND GATE   <client> [<version>] (<sha>): <METHOD> <path> (<service.endpoint>): <what differs>` line per call.
  Additions pass.
- **Call lists.** Each front-end deploy that ships apps (`all`, `sites`, `oversight`, `everything`, `frontends-only`)
  stores `/work/state/deploy/client-calls/<env>/web/<sha>.json` first (`CLIENT CALLS stored …`); one the log names but
  nobody stored is made from the hub, else the roll is refused. `academorix-mobile-build` records
  `client-calls/<env>/mobile/<version>/<sha>.json` after a release-profile store build passes its proof or an EAS
  Update is published. Supported = at or above the lower `forceUpdateBelow` of iOS and Android, read from the
  environment's `GET /config/bootstrap`; when that cannot be read, every recorded version is checked.
- **Rollback guard.** A roll is refused when the backend serving now has a migration file
  (`services/**/migrations/**`) the target lacks: a rollback across a migration, or a roll to another line. Migrations
  only go forward: fix forward instead.
- **Staging refuses; production warns until its switch.** On staging any of these refuses (and anything unreadable
  refuses: fail closed). On production they refuse only while `/etc/academorix-deploy/production-backend-gate` exists
  (the switch; content not read). Without it they log `BACKEND GATE WARNING (advisory …) would refuse: …` and the
  roll goes on. Lukas places the switch once the gate is verified on staging (owner / CTO call).
- **EAS Update is a deploy.** `academorix-mobile-build <sha> <android|ios> staging --update` publishes to the
  `staging` channel once the API gate passes. `… production --update` publishes to `production` only with the owner's
  approval marker `/work/state/deploy-approvals/production/<sha>.eas-update` (the format below, `target=eas-update`;
  one `/approve` publishes once, exit 6 otherwise). The EAS workflow `apps/academorix/mobile/.eas/workflows/staging.yml` runs the
  API gate before its staging updates and builds; `production.yml` before its builds.

`sudo -u academorix-deploy /usr/local/bin/academorix-deploy frontends-production-launch <sha> edge-maintenance [--dry-run]`

- Deploys the edge Worker `academorix-edge` alone (it carries ACA-2928's maintenance switch), deploy only, no route
  step: the one production piece that may go out without its backend version.
- Keeps every other production gate: launch tip, quick check, Doha region. Refused on staging.
- Needs the owner's GitHub Environment approval marker
  `/work/state/deploy-approvals/production/<sha>.edge-maintenance`. Run `frontends.yml` with env `prod` and target
  `edge` (or any run that calls `approve-production.yml` for that sha). When an approver's `/approve` closes the
  issue "Approve production: … <sha> …", the person relaying it (Lukas or the CTO, never an agent on its own) writes
  the marker:

  ```text
  environment=production
  target=edge-maintenance
  sha=<the full 40-hex sha>
  issue=<the approve-production issue number>
  approver=<the GitHub login that commented /approve>
  approved_at=<the /approve time, UTC, YYYY-MM-DDTHH:MM:SSZ>
  ```

  The tool refuses a marker that is a symlink or writable by other users, has a key twice, an unknown key or a
  wrong environment, target or sha. It refuses an approver who is not in `/etc/academorix-deploy/production-approvers`
  (one GitHub login per line, `#` comments, the repository's `PRODUCTION_APPROVERS`; no list = refused), and an
  approval more than 6 hours old. **One approval deploys once:** a real run logs
  `EDGE-MAINTENANCE APPROVAL consumed issue=#<n>`, and a second run with the same issue is refused (a failed run needs
  a new `/approve`). A dry run checks the marker and consumes nothing. The run writes one `AUDIT deploy-split
  target=edge-maintenance …` line.
- Every other production target (`all`, `sites`, `edge`) keeps the backend match, approval marker or not.

## The checkout: the commit's tracked tree and nothing else

The wrapper checks the sha out in `/work/state/deploy/wt-frontends`, a clone of the hub, and then runs
`git clean -ffdx` there (CTO, 30 Nov; ACA-2864), so the build sees exactly the tracked tree at that sha. No ignored
file of an earlier run, or of anyone, survives: no `apps/academorix/landing/.env.production.local` or other `.env*`,
no `.npmrc`, no build output (`.next`, `.open-next`, `dist`, `.turbo`), no nested repository and no `node_modules`.
`-x` drops every ignore rule (`.gitignore`, `info/exclude`, `core.excludesFile`), `-d` takes directories and the
second `-f` takes nested repositories. Nothing is excluded, not even `node_modules`: `pnpm install --frozen-lockfile`
relinks it from the pnpm store (the one install cache a build may use, checked by its integrity hashes) in seconds,
so no leftover package and no `.env` under `node_modules` can reach a build either.

Why the clean and not a fresh worktree per deploy: `git worktree add` writes into the hub's own `worktrees/` folder,
which the deploy user may not write (the hub belongs to another user), and a fresh clone per deploy copies every
object again. `git clean -ffdx` on the one clone gives the same tree.

git never lists, cleans or reports a path named `.git`, so a nested `.git` (a folder or a `gitdir:` file) inside a
tracked folder such as `apps/academorix/landing` would survive any `git clean` and make that folder another
repository: wrangler reads `git rev-parse HEAD` and `git log` there for the deploy's metadata, and any git command run
there runs that repository's config. The wrapper removes every `.git` under the checkout except the checkout's own,
before it fetches, and only under the exact checkout path.

Before the checkout the wrapper clears every assume-unchanged and every skip-worktree mark in the index (a mark would
hide a changed tracked file), one `git update-index` call per mark: given both options in one call, git 2.43 clears
only assume-unchanged. After the clean, `git status --porcelain --ignored=matching --untracked-files=all` must print
nothing, no nested `.git` may be left and no index entry may be marked; otherwise the run is refused (`… is not
exactly <sha> after the clean: <n> path(s) left`, `… holds <n> nested .git path(s) after the clean` or `… has marked
index entries after the checkout`, counts only) before any key is read, anything installed or built. The clean runs
only in that exact folder, a real folder at the top level of its own repository: a `wt-frontends` that is a link to a
folder elsewhere is refused before that folder is fetched, checked out or cleaned, and inside another repository the
run is refused and nothing is cleaned. No caller `GIT_*` setting reaches these git commands. The log line
`checkout <sha>: exact (git clean -ffdx, nothing untracked or ignored left)` records each clean checkout. A dry run
cleans the checkout too.

The other box wrappers have no deploy checkout to clean: `academorix-deploy` reads the hub with `git show` /
`git cat-file` only and checks nothing out, and `academorix-mobile-build` builds from a fresh `git archive` of the sha
in a new folder per build (no earlier file can be there).

## Keys: Infisical, read at run time (no secret file on the box)

The wrapper reads its keys from Infisical `<env>:/box/deploy` (`staging` for staging, `prod` for production), the
folder `packages/academorix/cli/src/core/scripts/box/encore-login` reads, with the same box deploy identity (`/etc/academorix-deploy/infisical.env`,
owner `academorix-deploy`, mode 0400, `apps/academorix/docs/src/internal/runbooks/secrets-sync.md`) and the same Universal Auth login. The
identity file is parsed, never executed, and its path is fixed in the wrapper: the caller's environment is dropped,
so no other identity, folder or Infisical server can be pointed at.

| Name                                           | Targets          | Environments  | Needed                                                     |
| ---------------------------------------------- | ---------------- | ------------- | ---------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`                         | every deploy     | staging, prod | **required**: a missing one refuses the run, naming it     |
| `CLOUDFLARE_ACCOUNT_ID`                        | every deploy     | staging, prod | optional (an id; `apps/*/wrangler.jsonc` name it too)      |
| `CF_ACCESS_AUD`                                | every deploy     | staging       | optional: unset, staging's Dev tools refuse every call     |
| the public build keys (`PUBLIC_KEYS` in the wrapper: the `VITE_*` / `NEXT_PUBLIC_*` names of `deploy-frontends.sh`, less every ad name: the console's `VITE_META_PIXEL_ID`, `VITE_GOOGLE_ADS_ID`, `VITE_GOOGLE_ADS_SIGNUP_LABEL` and the landing's production ad switch `NEXT_PUBLIC_AD_PIXELS_PRODUCTION`) | every deploy | staging, prod | optional: an unset one turns its feature off (Sentry, Google sign-in, analytics) |
| `SEED_KEY`, `SEED_API_URL`                     | `seed`           | staging       | **required** for `seed`                                    |

Only those names are taken. Everything else in the folder (`ENCORE_CLIENT_ID` / `ENCORE_CLIENT_SECRET`, any other
name) never reaches a step, and `seed` takes no Cloudflare token. No ad name ever comes from the box (ACA-2867,
restored from `991bd5235b`): the wrapper never names, reads, exports or passes the console's three ad ids or the
landing's production ad switch `NEXT_PUBLIC_AD_PIXELS_PRODUCTION`, from the folder or from the caller (any `VITE_*` /
`NEXT_PUBLIC_*` name the caller exported is dropped before the folder is read, with or without `FE_CLEAN`), so a box
build carries no ad tag. Production ad pixels switch on only through the landing's reviewed code
(`apps/academorix/landing/src/functions/ad-pixels.function.ts`: no ad id is read in production, G13 / ACA-2109), never
through a build name. A value of `__unset__` counts as not set. A
refused login, an unreadable folder, a missing required name, a value that is not one line or a name listed twice
refuses the run before the install (exit 1); the log line names what is missing, never a value.

No value is printed, logged, written to a file or put on a command line by the wrapper: the Infisical CLI gets the
identity and its short-lived token from its environment, the folder's text stays in a shell variable, and the keys
reach `deploy-frontends.sh` through its environment only, as `DEPLOY_SECRETS_IN_ENV=1` (no Infisical call there,
no typed-commit prompt: the deploy tool's gates are the approval). The CLI's error text, which holds no value, is
kept in a temporary file in `/work/state/deploy` and removed at once. The wrapper starts from an empty environment
and runs `pnpm install` with no key in it.

## Dry run

```bash
sudo -u academorix-deploy /usr/local/bin/academorix-deploy frontends-staging-launch <sha> everything --dry-run
```

Runs every gate, checks the sha out (cleaned, as above) and lists the steps `deploy-frontends.sh` would take (its
`--plan`). No install, no Infisical call, no key read, nothing deployed. It says whether the box deploy identity is
there and which names a real run reads.

## Log lines

`/work/state/deploy/staging.log` (and the terminal): `<time> <user> frontends[<env>] …`: `plan … secrets=infisical`,
`checkout <sha>: exact (git clean -ffdx, nothing untracked or ignored left)`,
`keys from Infisical <env>:/box/deploy (box deploy identity; names only): <names>`, the `note` when no public build
key is set, `install all`, `deploy-frontends <env> <all|sites|oversight>`, `edge wrangler deploy (staging)` or
`edge wrangler deploy (prod, deploy only: no route step)`, `<step> rc=<n>`, `end <sha> rc=<n>`. The step output also
goes to `/work/state/deploy/fe-deploy.log`, the install output to `/work/state/deploy/fe-install.log`. The gate lines
(`GATES OK`, `BACKEND OK`) are the deploy tool's, printed before it starts the wrapper.

## Owner steps (you type every value; no agent does)

1. **Cloudflare**, account `Academorix` → My Profile → API Tokens → Create Token → Custom token, named
   `academorix-box-frontends-deploy`. The minimum `deploy-frontends.sh`, wrangler, `cf-host-routes.mjs`,
   `cf-edge-bindings.mjs` and `cf-edge-routes.mjs` call for the box targets:
   - Account → **Workers Scripts → Edit**: deploys `academorix-console`, `academorix-operator`, `academorix-web`,
     `academorix-docs`, `academorix-sites`, `academorix-edge` and their `-staging` Workers, and
     `academorix-oversight-staging`; covers the reads of `cf-edge-bindings.mjs` (the Workers list) and
     `cf-host-routes.mjs` (the Workers Custom Domains list). Cloudflare scopes this permission to the account, not
     to named Workers.
   - Account → **Workers KV Storage → Edit**: `opennextjs-cloudflare deploy` fills the landing's page cache
     (`NEXT_INC_CACHE_KV`, `apps/academorix/landing/wrangler.jsonc`).
   - Account → **D1 → Edit**: the same deploy prepares the landing's tag cache (`academorix-web-staging-tags`,
     `academorix-web-tags`).
   - Zone → **Zone → Read** on `academorix.com`, `academorix.online` and `academorix.site`: wrangler and the route
     scripts look each zone up by name (and account).
   - Zone → **Workers Routes → Edit** on `academorix.com`, `academorix.online` and `academorix.site`: the console's
     catch-all routes and `*.sites.academorix.com/*` (production), the no-Worker host exclusions of
     `cf-host-routes.mjs`, the staging edge routes of `cf-edge-routes.mjs` (all `academorix.com`), the academy
     websites' `*.academorix.online/*` (staging) and `*.academorix.site/*` (production).
   - No DNS permission. The console, the ops console, the landing and the help centre are Worker Custom Domains on
     `academorix.com` (`custom_domain: true` in their `wrangler.jsonc`); wrangler attaches them on every deploy, and
     Cloudflare's attach call takes Workers Scripts Edit and creates the host's DNS record itself. No script and no
     wrangler step calls a DNS endpoint. DNS Edit on the production apex zone would let a leaked box token re-point
     any `academorix.com` host, so it stays off the token.
   - Only if the first staging deploy fails with an authentication error on a custom-domain attach: add Zone → **DNS
     → Edit** on `academorix.com` only (never `academorix.online` or `academorix.site`), then run the deploy again.
   - Nothing else: no Account Settings read (every deployed block names `account_id`, so wrangler never lists
     accounts), no User permissions, no R2, Pages or Workers Tail. Account Resources: Include → `Academorix`. Zone
     Resources: Include → Specific zone, the three zones above. Client IP Address Filtering: Is in → box 1's public
     IPv4, so the token works from box 1 only.
2. **Infisical**, the project the box deploy identity reads (`INFISICAL_PROJECT_ID` of
   `/etc/academorix-deploy/infisical.env`, the project and folder that already hold `ENCORE_CLIENT_ID`), folder
   `/box/deploy`:
   - environment `staging`: `CLOUDFLARE_API_TOKEN` (the token of step 1, required); `CLOUDFLARE_ACCOUNT_ID` =
     `8c6048c0174bc3ae148c88792e7db5a9`; `CF_ACCESS_AUD` (the value in `staging:/ci`); `SEED_KEY` (the value in
     `staging:/ci`) and `SEED_API_URL` (the `staging-gcp` GitHub Environment's `SEED_API_URL` variable) for `seed`;
     each public build key of the table above that has a real value in `staging:/ci`, same value.
   - environment `prod`: `CLOUDFLARE_API_TOKEN` (required); `CLOUDFLARE_ACCOUNT_ID` =
     `8c6048c0174bc3ae148c88792e7db5a9`; each public build key that has a real value in `prod:/ci`. Nothing else
     (never an ad name: the wrapper would not take one anyway).
   - The machine identity `academorix-box-deploy` already reads `/box/deploy` in both environments: no change.
3. **Box 1**: if `/etc/academorix-deploy` still holds `frontends-staging.env`, `frontends-prod.env`,
   `public-build-staging.env` or `public-build-prod.env` (placed for the first version of this wrapper), delete each
   with `sudo shred -u /etc/academorix-deploy/<that file>`: the wrapper no longer reads them.
4. **Install** (below), then the dry run above, and the first real staging run must log
   `keys from Infisical staging:/box/deploy` and end `rc=0`.

## Install (owner, once)

Keeps the installed file as `academorix-deploy-frontends.before-r2`, then installs the wrapper from the deployed
checkout. Roll back by copying `.before-r2` back over it. Every later reinstall of the wrapper uses the pinned,
cleaned steps of "Clean-checkout reinstall (ACA-2864)" below.

```bash
cd /work/state/deploy/wt-frontends && sudo -u academorix-deploy git -c safe.directory=/work/git/academorix.git fetch -q origin && sudo -u academorix-deploy git checkout -q --detach <sha of the landed commit> && sudo cp -p /usr/local/lib/academorix-deploy/academorix-deploy-frontends /usr/local/lib/academorix-deploy/academorix-deploy-frontends.before-r2 && sudo install -m 0755 packages/academorix/cli/src/core/scripts/box/academorix-deploy-frontends /usr/local/lib/academorix-deploy/academorix-deploy-frontends
```

The wrapper runs with `PATH=/usr/local/lib/academorix-deploy/bin:/usr/local/bin:/usr/bin:/bin`; check that the tools
it calls are there (one path per tool):

```bash
sudo -u academorix-deploy /usr/bin/env PATH=/usr/local/lib/academorix-deploy/bin:/usr/local/bin:/usr/bin:/bin sh -c 'command -v infisical git flock pnpm node'
```

## Deploy split install (Lukas, with ACA-2928)

The deploy tool itself changes too (the deploy split's gates live there). Keep the installed copy, then install both
files and the API gate (w2) from the deployed checkout at the landed sha, create the approvals folder and place the
approver list (GitHub logins only, no secret):

```bash
cd /work/state/deploy/wt-frontends && sudo cp -p /usr/local/bin/academorix-deploy /usr/local/bin/academorix-deploy.before-split && sudo install -m 0755 packages/academorix/cli/src/core/scripts/box/academorix-deploy /usr/local/bin/academorix-deploy && sudo install -m 0755 packages/academorix/cli/src/core/scripts/box/academorix-deploy-frontends /usr/local/lib/academorix-deploy/academorix-deploy-frontends && sudo install -d -m 0755 /work/state/deploy-approvals/production
```

```bash
cd /work/state/deploy/wt-frontends && sudo install -m 0644 packages/academorix/cli/src/core/scripts/check/api-compat-gate.mjs /usr/local/lib/academorix-deploy/api-compat-gate.mjs
```

Then write `/etc/academorix-deploy/production-approvers` (mode 0644, root-owned, one login per line). Roll back by
copying `academorix-deploy.before-split` back. After the install, store the inventory of the backend each environment
serves now (`store-api-inventory`, above); until then every `frontends-only` is refused (fail closed). Production
`frontends-only` stays off: `/etc/academorix-deploy/production-frontends-only` is placed only after the gate is
verified on staging (owner / CTO call). `academorix-mobile-build` reads the same installed gate.

w3 adds no new file to install beyond the newer copies of the same three (tool, wrapper unchanged since w2, gate) and
`academorix-mobile-build` (runbook `mobile-release.md` 4f, its new blob id). Install the gate in the SAME step as the
tool: from w3 on, a staging backend roll without the installed gate is refused (fail closed). Production's backend
gates stay advisory until `/etc/academorix-deploy/production-backend-gate` is placed (owner / CTO call, after staging
proves them). `client-calls/` is created by the tools under `/work/state/deploy` (no install step).

## Oversight on staging (ACA-2864): reinstall, then the first `academorix-oversight-staging` deploy

**Why a reinstall.** The wrapper installed on 30 Nov (the deploy split, from `tools/box/`) still runs
`packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh` and `packages/academorix/cli/src/core/scripts/deploy/seed-env.sh`. Since the layout move those files live under
`packages/academorix/cli/src/core/scripts/deploy/`, so every box frontends run of a current `development` sha fails
before a step starts, Oversight included. Install the deploy tool, the wrapper and the API gate again, from one landed
sha, in one go. Lukas or the CTO runs it (sudo on box 1). No value is typed and no secret is read.

1. **Install** from the deployed checkout at the landed sha. Each installed file is kept first as `.before-2864`;
   roll back by copying it back.

   ```bash
   cd /work/state/deploy/wt-frontends && sudo -u academorix-deploy git -c safe.directory=/work/git/academorix.git fetch -q origin && sudo -u academorix-deploy git checkout -q --force --detach <landed sha> && sudo cp -p /usr/local/bin/academorix-deploy /usr/local/bin/academorix-deploy.before-2864 && sudo cp -p /usr/local/lib/academorix-deploy/academorix-deploy-frontends /usr/local/lib/academorix-deploy/academorix-deploy-frontends.before-2864 && sudo install -m 0755 packages/academorix/cli/src/core/scripts/box/academorix-deploy /usr/local/bin/academorix-deploy && sudo install -m 0755 packages/academorix/cli/src/core/scripts/box/academorix-deploy-frontends /usr/local/lib/academorix-deploy/academorix-deploy-frontends && sudo install -m 0644 packages/academorix/cli/src/core/scripts/check/api-compat-gate.mjs /usr/local/lib/academorix-deploy/api-compat-gate.mjs
   ```

2. **Check** that each installed file is the sha's blob, and that the wrapper names the new script path. Every line
   must say `ok`.

   ```bash
   cd /work/state/deploy/wt-frontends && for p in box/academorix-deploy:/usr/local/bin/academorix-deploy box/academorix-deploy-frontends:/usr/local/lib/academorix-deploy/academorix-deploy-frontends check/api-compat-gate.mjs:/usr/local/lib/academorix-deploy/api-compat-gate.mjs; do src="packages/academorix/cli/src/core/scripts/${p%%:*}"; dst="${p#*:}"; [ "$(sudo -u academorix-deploy git rev-parse "HEAD:$src")" = "$(sudo -u academorix-deploy git hash-object "$dst")" ] && echo "ok $dst" || echo "MISMATCH $dst"; done; grep -q 'packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh' /usr/local/lib/academorix-deploy/academorix-deploy-frontends && ! grep -q 'packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh' /usr/local/lib/academorix-deploy/academorix-deploy-frontends && echo "ok wrapper path"
   ```

3. **Dry run.** `frontends-only` carries Oversight (`all` on staging) and, unlike the `oversight` target, does not
   wait for a staging backend rollout at the sha. It still needs the quick check, a `launch/*` tip and the API gate.

   ```bash
   sudo -u academorix-deploy /usr/local/bin/academorix-deploy frontends-staging-launch <sha> frontends-only --dry-run
   ```

   The plan must list `oversight` between the ops console and the landing.

4. **Deploy.** The same command without `--dry-run`, or the CI path (`frontends.yml`, staging: `deploy-frontends.sh
   staging all` runs the same `oversight` step). The step builds Oversight in production mode and runs `wrangler
   deploy --env staging` from `apps/oversight/oversight`, which creates the Worker `academorix-oversight-staging`
   (workers.dev off, no routes). The log must show `oversight rc=0`. Production stays off: the wrapper and
   `deploy-frontends.sh` both refuse `prod oversight`.

5. **Then the edge binding.** Only once `academorix-oversight-staging` exists: land the held edge branch (the
   `OVERSIGHT` service binding in the edge Worker's staging environment, Oversight off the staging pending list).
   Binding it earlier breaks the edge deploy (29 Nov). Production keeps no Oversight binding.

## Clean-checkout reinstall (ACA-2864): Lukas or the CTO, once the hardening lands

Until this is installed, the installed wrapper's clean (`-fd`) leaves ignored files in `wt-frontends` in place (an
ignored `apps/academorix/landing/.env.production.local` there would reach a build). Only the wrapper changes: the
deploy tool and the API gate stay as installed. If the Oversight reinstall above has not run yet, run it instead at
the same sha (it installs this wrapper too), then the CHECK of step 7 below.

Run one line at a time, each followed by its CHECK. Do not move on while a CHECK fails: stop and send the output to
the CTO. `<sha>` is the landed commit on `development` that carries this wrapper (40 hex characters), pasted as it is:
the install is pinned to that one commit, never to a moving ref such as `origin/development`, so the version installed
is the one named and not whatever the hub holds at the time. Every line is plain `git` (no `-c`): box 1's system
gitconfig trusts the hub (`safe.directory`). If git refuses with "detected dubious ownership", stop and tell the CTO;
do not add a flag or change a config.

1. Go to the deployed checkout (the literal path, as `STATE` and `WT` define it in the wrapper):

   ```bash
   cd /work/state/deploy/wt-frontends
   ```

   CHECK: `pwd` prints `/work/state/deploy/wt-frontends`.

2. Fetch the hub:

   ```bash
   sudo -u academorix-deploy git fetch origin
   ```

   CHECK: it ends without an error, and `sudo -u academorix-deploy git cat-file -e '<sha>^{commit}'` prints nothing
   (the sha is in the hub). If it prints `fatal: Not a valid object name`, the sha is not on the hub yet: stop.

3. Check out the pinned commit, detached, discarding any local change:

   ```bash
   sudo -u academorix-deploy git checkout -q --force --detach <sha>
   ```

   CHECK: it prints nothing.

4. Remove everything the commit does not track (untracked, ignored and nested repositories, `node_modules` too):

   ```bash
   sudo -u academorix-deploy git clean -ffdx
   ```

   CHECK: it prints only `Removing …` lines (or nothing).

5. Prove the tree is exactly the commit:

   ```bash
   sudo -u academorix-deploy git status --porcelain --ignored
   ```

   CHECK: it prints nothing.

   ```bash
   sudo -u academorix-deploy git rev-parse HEAD
   ```

   CHECK: it prints the `<sha>`, character for character. Any other output: stop, install nothing.

6. Keep the installed wrapper:

   ```bash
   sudo cp -p /usr/local/lib/academorix-deploy/academorix-deploy-frontends "/usr/local/lib/academorix-deploy/academorix-deploy-frontends.before-$(date -u +%Y%m%dT%H%MZ)"
   ```

   CHECK: `ls -l /usr/local/lib/academorix-deploy/` lists a new `academorix-deploy-frontends.before-<UTC time>` file.

7. Install the wrapper from the checkout:

   ```bash
   sudo install -m 0755 packages/academorix/cli/src/core/scripts/box/academorix-deploy-frontends /usr/local/lib/academorix-deploy/academorix-deploy-frontends
   ```

   CHECK: `git hash-object /usr/local/lib/academorix-deploy/academorix-deploy-frontends` prints the same id as
   `sudo -u academorix-deploy git rev-parse '<sha>:packages/academorix/cli/src/core/scripts/box/academorix-deploy-frontends'`,
   and on the installed file `grep -c 'clean --quiet -ffdx'` prints `1`, `grep -c 'nested_git_path'` prints `4`,
   `grep -c 'update-index --no-skip-worktree -z'` prints `1` and `grep -c 'compgen -e'` prints `2` (`1` for the
   hardening alone, without ACA-2867's caller drop). Otherwise the `<sha>` does not carry the hardening: stop and tell
   the CTO. With ACA-2867 (the ad-switch guard), `grep -cE 'VITE_META_PIXEL_ID|AD_PIXELS'` on the installed file
   prints `0` and `grep -c 'VITE_\* | NEXT_PUBLIC_\*) unset'` prints `1`.

8. Dry run (it cleans the checkout like a real run). `<launch sha>` is one the deploy tool accepts for a staging
   `frontends-only` (a `launch/*` tip with its quick check and the API gate, as in the Oversight steps above):

   ```bash
   sudo -u academorix-deploy /usr/local/bin/academorix-deploy frontends-staging-launch <launch sha> frontends-only --dry-run
   ```

   CHECK: the log shows `frontends[staging] checkout <launch sha>: exact (git clean -ffdx, nothing untracked or ignored
   left)` right after the `plan` line.

Roll back by copying the newest `academorix-deploy-frontends.before-*` file back over the installed file.

## Threat notes (the clean checkout)

What the checkout and its clean do not cover, and what each case costs:

1. **The clone's own `.git` and the deploy user's home can still act on a checkout.** The deploy clone's
   `/work/state/deploy/wt-frontends/.git` (hooks such as `post-checkout`, config filters) and the deploy home's
   gitconfig (`/work/state/deploy/home`) run when git checks out, in the install steps above and in every wrapper
   run. The clean removes untracked and ignored files and every nested `.git`, never the checkout's own `.git` or
   the home. Only the deploy user can write them, and the CTO accepted this on 30 Nov. Anyone who can already act as
   `academorix-deploy` can run code as it without a hook; the deploy user's accounts and `sudo` rules are where this
   is held, not the wrapper.
2. **An unreadable leftover directory makes every deploy refuse.** A folder in `wt-frontends` that the deploy user
   cannot read or enter (a mode-0 folder, a root-owned one) cannot be cleaned: `git clean -ffdx` fails, the wrapper
   ends `cannot clean …` (or the check after it reports paths left) before any key is read, and every later deploy
   refuses the same way until a human removes or fixes that folder. Nothing deploys over it. Install step 4 fails
   there too: fix the folder first (with `sudo`, by hand, naming the exact path), then run the steps again.
3. **Every run removes `node_modules`.** The clean takes `node_modules` too, so each deploy runs
   `pnpm install --frozen-lockfile` and relinks it from the pnpm store (checked by its integrity hashes). The install
   takes seconds when the store has every package (a package it lacks is downloaded, and is checked against the
   lockfile's hashes like the rest); a deploy is never served from the previous run's `node_modules`.

## Tests

`node --test packages/academorix/cli/__tests__/box/academorix-deploy.test.mjs packages/academorix/cli/__tests__/box/academorix-deploy-frontends.test.mjs
packages/academorix/cli/__tests__/deploy/deploy-frontends.test.mjs packages/academorix/cli/__tests__/ci/api-compat-gate.test.mjs` (Linux: the tools need `flock`, GNU `stat` and GNU `date`). They use stubs, a fake Infisical CLI that answers from
fixture files and a throwaway hub: no network, no Infisical or Cloudflare call, fake values only.
