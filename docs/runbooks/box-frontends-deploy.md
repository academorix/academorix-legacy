# Box 1 frontends deploy

`academorix-deploy frontends-staging-launch <sha> <target>` (and `frontends-production-launch`) gates the run and
then starts the frontends wrapper, `tools/box/academorix-deploy-frontends`, installed as
`/usr/local/lib/academorix-deploy/academorix-deploy-frontends`. The wrapper is in git (ACA-2864). It used to be a
root-owned file outside git that ran its own build and wrangler steps, so a new target in
`tools/scripts/deploy-frontends.sh` (Oversight, the edge route step) never ran on the box. Now the wrapper only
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
| `seed`       | `tools/scripts/seed-env.sh staging-gcp`                                      | staging only   |

`all` on staging covers the console, the ops console, Oversight, the landing, the help centre, the host routes and
the academy websites. It never carries the edge (CTO ruling, 29 Nov): `everything` adds the edge and its route step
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

## Keys: Infisical, read at run time (no secret file on the box)

The wrapper reads its keys from Infisical `<env>:/box/deploy` (`staging` for staging, `prod` for production), the
folder `tools/box/encore-login` reads, with the same box deploy identity (`/etc/academorix-deploy/infisical.env`,
owner `academorix-deploy`, mode 0400, `docs/runbooks/secrets-sync.md`) and the same Universal Auth login. The
identity file is parsed, never executed, and its path is fixed in the wrapper: the caller's environment is dropped,
so no other identity, folder or Infisical server can be pointed at.

| Name                                           | Targets          | Environments  | Needed                                                     |
| ---------------------------------------------- | ---------------- | ------------- | ---------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`                         | every deploy     | staging, prod | **required**: a missing one refuses the run, naming it     |
| `CLOUDFLARE_ACCOUNT_ID`                        | every deploy     | staging, prod | optional (an id; `apps/*/wrangler.jsonc` name it too)      |
| `CF_ACCESS_AUD`                                | every deploy     | staging       | optional: unset, staging's Dev tools refuse every call     |
| the public build keys (`PUBLIC_KEYS` in the wrapper: the `VITE_*` / `NEXT_PUBLIC_*` names of `deploy-frontends.sh`) | every deploy | staging, prod | optional: an unset one turns its feature off (Sentry, Google sign-in, analytics) |
| `SEED_KEY`, `SEED_API_URL`                     | `seed`           | staging       | **required** for `seed`                                    |

Only those names are taken. Everything else in the folder (`ENCORE_CLIENT_ID` / `ENCORE_CLIENT_SECRET`, any other
name) never reaches a step, and `seed` takes no Cloudflare token. A value of `__unset__` counts as not set. A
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

Runs every gate, checks the sha out and lists the steps `deploy-frontends.sh` would take (its `--plan`). No install,
no Infisical call, no key read, nothing deployed. It says whether the box deploy identity is there and which names a
real run reads.

## Log lines

`/work/state/deploy/staging.log` (and the terminal): `<time> <user> frontends[<env>] …`: `plan … secrets=infisical`,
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
     (`NEXT_INC_CACHE_KV`, `apps/web/wrangler.jsonc`).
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
     `8c6048c0174bc3ae148c88792e7db5a9`; each public build key that has a real value in `prod:/ci`. Nothing else.
   - The machine identity `academorix-box-deploy` already reads `/box/deploy` in both environments: no change.
3. **Box 1**: if `/etc/academorix-deploy` still holds `frontends-staging.env`, `frontends-prod.env`,
   `public-build-staging.env` or `public-build-prod.env` (placed for the first version of this wrapper), delete each
   with `sudo shred -u /etc/academorix-deploy/<that file>`: the wrapper no longer reads them.
4. **Install** (below), then the dry run above, and the first real staging run must log
   `keys from Infisical staging:/box/deploy` and end `rc=0`.

## Install (owner, once)

Keeps the installed file as `academorix-deploy-frontends.before-r2`, then installs the wrapper from the deployed
checkout. Roll back by copying `.before-r2` back over it.

```bash
cd /work/state/deploy/wt-frontends && sudo -u academorix-deploy git -c safe.directory=/work/git/academorix.git fetch -q origin && sudo -u academorix-deploy git checkout -q --detach <sha of the landed commit> && sudo cp -p /usr/local/lib/academorix-deploy/academorix-deploy-frontends /usr/local/lib/academorix-deploy/academorix-deploy-frontends.before-r2 && sudo install -m 0755 tools/box/academorix-deploy-frontends /usr/local/lib/academorix-deploy/academorix-deploy-frontends
```

The wrapper runs with `PATH=/usr/local/lib/academorix-deploy/bin:/usr/local/bin:/usr/bin:/bin`; check that the tools
it calls are there (one path per tool):

```bash
sudo -u academorix-deploy /usr/bin/env PATH=/usr/local/lib/academorix-deploy/bin:/usr/local/bin:/usr/bin:/bin sh -c 'command -v infisical git flock pnpm node'
```

## Tests

`node --test tools/box/academorix-deploy-frontends.test.mjs tools/scripts/deploy-frontends.test.mjs` (Linux: the
wrapper needs `flock` and GNU `stat`, like the deploy tool). They use stubs, a fake Infisical CLI that answers from
fixture files and a throwaway hub: no network, no Infisical or Cloudflare call, fake values only.
