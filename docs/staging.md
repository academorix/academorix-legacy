# Staging environment

Operational guide for the Academorix staging environment. **Staging has never been deployed yet**
(Encore Cloud staging, Cloudflare staging Workers and the EAS preview build are all still to do);
this is the order to do it in. The release checks live in `docs/standards/release-smoke-checklist.md`, the open
items in `REMAINING-TASKS.md`.

## Domains

Decided by the owner on 2026-10-03.

| Surface | Production                           | Staging                                                                                        |
| ------- | ------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Landing | `https://academorix.com` (`www.` redirects to the apex) | `https://staging.academorix.com`                                            |
| Console | `https://console.academorix.com`     | `https://staging.console.academorix.com`                                                       |
| API     | `https://api.academorix.com`         | `https://staging.api.academorix.com` once that custom domain exists in Encore; until then `https://staging.api.academorix.com` is the configured value |
| Studio  | `https://academorix.sanity.studio`   | `https://academorix-staging.sanity.studio` (only when `SANITY_DEPLOY_TOKEN` exists)            |

Retired: `staging-app.academorix.com`, `app.academorix.com`, `api-staging.academorix.com`.
Kept on purpose: the workspace hosts `<slug>.academorix.app` (a UI hint in `apps/console/src/lib/workspace-host.ts`,
and a Better Auth trusted origin / CORS entry — `https://academorix.app`, `https://*.academorix.app` in
`services/encore.app` and `packages/figentra/identity/src/server/index.ts`), plus `cal.academorix.app` (calendar feed
host, `services/academy/scheduling/feeds.ts`) and `releases.academorix.app` (Tauri updater endpoint). Their future is
the open item "Workspace hosts: decide `.app` vs `.com`" (`REMAINING-TASKS.md` 3.14).

Cloudflare account `Academorix` (`8c6048c0174bc3ae148c88792e7db5a9`, written in each `wrangler.jsonc`):

| Worker                       | Config                                  | Host                                 |
| ---------------------------- | --------------------------------------- | ------------------------------------ |
| `academorix-web`             | `apps/web/wrangler.jsonc`               | `academorix.com`, `www.academorix.com` |
| `academorix-web-staging`     | `apps/web/wrangler.jsonc` `env.staging` | `staging.academorix.com`             |
| `academorix-console`         | `apps/console/wrangler.jsonc`           | `console.academorix.com`             |
| `academorix-console-staging` | `apps/console/wrangler.jsonc` `env.staging` | `staging.console.academorix.com` |

## Pipeline (GitHub Actions, `figentra/academorix`)

| Trigger                       | Workflow             | Does                                                                                                                                        |
| ----------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Pull request                  | `ci.yml`             | verify (format, lint, typecheck, build, tests) on GitHub-hosted runners |
| Push to `main`                | `ci.yml`, `frontends.yml` | verify; then landing → `academorix-web-staging`, console → `academorix-console-staging`, academy websites → `academorix-sites-staging` (`tools/scripts/deploy-frontends.sh`) |
| Push to `main` / PR touching `services/` or `packages/` | `backend.yml` | `encore test` once in GitHub (PRs: the gate); on `main`, then the Encore staging rollout of that SHA with `skip_tests` (≈10 min instead of ≈35). Manual run can deploy only (`skip-tests`) |
| Manual (`workflow_dispatch`)  | `frontends.yml` env=prod, `backend.yml` env=prod, `release.yml` mobile | production: landing + console, backend rollout, each in the `production` environment (main only); EAS Build + Submit in `mobile-production` |

Staging build values (public, not secrets): landing `NEXT_PUBLIC_SITE_URL=https://staging.academorix.com`,
`NEXT_PUBLIC_CONSOLE_URL=https://staging.console.academorix.com`, Sanity project `8h1qe8ww` dataset
`production`, `ACADEMORIX_APP_ENV=staging`, `ACADEMORIX_API_URL` = the staging API; console
`VITE_APP_ENV=staging`, `VITE_API_URL` = the staging API. Production uses `https://academorix.com`,
`https://console.academorix.com` and `https://api.academorix.com`.

Backend non-secret config is not set in Encore: Encore Cloud provides no arbitrary process env vars, so
every per-environment value (console and site origins, Footbar client id, redirect URI and tier,
sign-in and calendar client ids, the person-registry gate) lives in code in
`services/lib/env-config.ts`, selected by `appMeta().environment`. Only secrets (`encore secret set`)
are set by a human. Still to provide there: the Google / Microsoft / Apple sign-in and the Google /
Microsoft calendar client ids (empty = provider off), and the production Footbar client id.

### Local CI (`pnpm ci:local`, act)

When GitHub Actions can't run (minutes, billing), the same checks run on a laptop.

**`pnpm ci:local`** (`tools/ci/ci-local.mjs`) runs the checks of `.github/workflows/*.yml`
natively, in CI's order, printing **PASS / FAIL / SKIP** per step and a summary with timings; it
exits 1 if any step failed. It needs **no secret**: it assumes `pnpm install` already ran here (the
paid packages need `HEROUI_AUTH_TOKEN` / `UNIWIND_AUTH_TOKEN` only at install time). The console
e2e signs in with a throwaway demo password generated for the run and loaded into the local seed;
it is never printed or written to a file.

| Step | What runs (same as the workflow) | Needs |
| --- | --- | --- |
| `format` | `pnpm format:check` (verify › Lint & Typecheck) | — |
| `lint` | `pnpm lint` | — |
| `typecheck` | `pnpm typecheck` | Encore CLI (`encore gen wrappers`) |
| `unit` | `turbo run test --filter=!@academorix/backend` (verify › Unit Tests) | — |
| `backend` *(heavy)* | `encore test` in `services/`, then `SEED_COVERAGE=1 encore test lib/seed/coverage.test.ts` alone (it resets every table); app unlinked for the step, restored after (backend.yml). `CI_LOCAL_ENCORE_TEST="dir/file.test.ts …"` reruns just those | Encore CLI, Docker (OrbStack) |
| `build` *(heavy)* | `pnpm build` (verify › Build) | — |
| `bundle-size` *(heavy)* | console staging build + `pnpm budget:console` (verify › Bundle Size Budgets) | — |
| `console-size` *(heavy)* | console production build + `pnpm budget:console` (Console Bundle Size Check) | — |
| `e2e-landing` *(heavy)* | `pnpm e2e:landing` (`next build` + `next start` on **:4100**) | port 4100 free |
| `lighthouse` *(heavy)* | web build + `lhci autorun` (`next start` :4100); the report stays in `.cache/ci-local/lhci` (CI uploads to temporary public storage) | port 4100 free |
| `e2e-console` *(heavy)* | `encore run` on **:4000** + `POST /dev/seed`, then `pnpm e2e:console` and the axe scan `--project=console console/a11y.spec.ts` (verify › E2E Console, Accessibility Audit; Console Accessibility Audit) | Encore CLI, Docker, ports 4000 + 4200 free |
| `api-e2e` *(heavy)* | `api-inventory.mjs --check`, then `tools/scripts/api-e2e.sh` (starts `encore run` on :4000, seeds, runs the generated API sweeps) (api-e2e.yml) | Encore CLI, Docker, port 4000 free |
| `a11y-lint` | `<img>` without `alt` in `apps/console/src` (warns, like the workflow) | — |

```bash
pnpm ci:local                         # everything
pnpm ci:local --fast                  # no heavy steps: format, lint, typecheck, unit, a11y-lint
pnpm ci:local --only lint,unit        # just these (repeatable or comma-separated)
pnpm ci:local --skip backend          # all but these
pnpm ci:local --bail                  # stop at the first failure
pnpm ci:local --list                  # the steps
```

Servers the script starts are stopped when the step ends (also on Ctrl-C); the dev servers on
:3100 / :3200 are never touched. Background logs: `.cache/ci-local/*.log` (ignored by version
control). A step whose fixed port is taken fails with the port named
(`lsof -nP -iTCP:<port> -sTCP:LISTEN`). The backend suite is flaky when another `encore test` shares
the machine's database cluster: run it alone, and rerun a failing file on its own
(`cd services && encore test <dir>/<file>.test.ts`) before calling a failure real.

**Google Fonts offline.** `apps/web/components/site/fonts.ts` loads nine `next/font/google`
families at build time, and this machine's route to `fonts.googleapis.com` is flaky (one family
timing out fails the build). Every web build in `ci:local` therefore runs under
`node tools/ci/google-fonts-mock.cjs --run -- <command>`: it derives the exact stylesheet URLs from
`fonts.ts` with Next's own helpers, downloads each stylesheet and font file **once** (curl with the
default family, `-6`, `-4`, then Node's fetch) into `.cache/ci-local/google-fonts/`, serves the font
files from a loopback port (Turbopack fetches font files over HTTP even when the stylesheets are
mocked), writes the responses module and runs the command with `NEXT_FONT_GOOGLE_MOCKED_RESPONSES`
pointing at it. Any local web build can use it, e.g. the staging Worker build:

```bash
ACADEMORIX_APP_ENV=staging ACADEMORIX_API_URL=https://staging.api.academorix.com \
NEXT_PUBLIC_SITE_URL=https://staging.academorix.com NEXT_PUBLIC_CONSOLE_URL=https://staging.console.academorix.com \
NEXT_PUBLIC_SANITY_PROJECT_ID=8h1qe8ww NEXT_PUBLIC_SANITY_DATASET=production \
node tools/ci/google-fonts-mock.cjs --run -- pnpm --filter @academorix/web build:cf
```

`CI_LOCAL_FONTS=live pnpm ci:local …` builds against Google instead; delete the cache folder to
refetch; a new family in `fonts.ts` is picked up automatically. Real CI never uses the mock: the
workflows download the fonts normally.

**act — the workflows themselves in Docker.** `brew install act`. `.actrc` pins the runner image
(`catthehacker/ubuntu:act-latest`) and `--container-architecture linux/amd64` (Apple silicon:
slower under emulation, but the same binaries as GitHub's runners).

```bash
act -l                                                                    # every job, per workflow and event
act -j a11y-lint -W .github/workflows/console-a11y.yml                    # a real run (no install, no secret)
act pull_request -e .github/act/pull_request.json -n -W .github/workflows/preview.yml   # dry run: the plan only
act workflow_dispatch -n -W .github/workflows/deploy-staging.yml          # deploy / release: ONLY ever -n
```

`act pull_request` needs an event payload (`-e .github/act/pull_request.json`). CI gets its
secrets from Infisical `/ci` through OIDC, which act can't do: under act the vault step is a no-op
(`vars.INFISICAL_IDENTITY_ID` unset), so jobs that install the workspace get the stub builds of the
paid packages and `build` / `typecheck` fail there for that reason alone. Inject names for one
command only — `infisical run --env staging --path /ci -- act -j <job> -W <workflow> -s NAME` (`-s
NAME` with no value reads `NAME` from the environment; secrets only reach `${{ secrets.NAME }}`,
not a step's env). Never create `.secrets`, `.env.act` or any file with a value, and never run a
deploy or release job without `-n`. The backend suite and the e2e jobs need Docker-in-Docker and
local ports: run them with `pnpm ci:local`.

**Not runnable locally:** `Mobile E2E (Maestro)` needs a macOS runner with Xcode and a booted
simulator plus Metro on :8082 (runs on push to `main` only); the deploy / preview / release jobs
touch Cloudflare, Encore Cloud, Sanity and EAS for real, so locally they are dry runs (`act -n`).

## One-time owner setup

1. **Encore GitHub integration:** Encore Cloud, app `academorix-xt52`, connect GitHub repo
   `figentra/academorix`, root directory `services`, with **push-to-deploy OFF** for staging
   (`backend.yml` triggers the rollout). Create an Encore **OAuth client** (Settings → OAuth Clients)
   and put `ENCORE_CLIENT_ID` / `ENCORE_CLIENT_SECRET` into Infisical `/ci` (staging; prod later) —
   without them `backend.yml` tests but skips the deploy with a notice.
2. **Cloudflare API token** from the `Academorix` account (permissions: Workers Scripts edit, Workers
   Routes edit, DNS edit on the `academorix.com` zone) into Infisical `/ci` as `CLOUDFLARE_API_TOKEN`,
   with `CLOUDFLARE_ACCOUNT_ID=8c6048c0174bc3ae148c88792e7db5a9`, in both `staging` and `prod`. The
   `academorix.com` zone must be on that account (custom domains create their DNS records on first deploy).
3. **Infisical machine identity** for GitHub OIDC (trusting `repo:academorix@298895523/academorix-legacy@1394036842:*`, read on `/ci`);
   set the repository variables `INFISICAL_IDENTITY_ID` and `INFISICAL_PROJECT_SLUG` (and `TURBO_TEAM`).
   Optional: `SANITY_DEPLOY_TOKEN` in `/ci` to enable Studio deploys.
4. **GitHub Environment `production`** (and `mobile-production` for EAS), deployment branches `main` only.
   Required reviewers need GitHub Enterprise on a private repository, so the human gate is the approval
   issue instead: set the repository variable `PRODUCTION_APPROVERS` (`docs/runbooks/ci.md` "Production
   approval"). The `staging` environment is created automatically; leave it without reviewers.
5. First staging deploy creates the staging Workers; run `deploy-staging` once (`workflow_dispatch`) before
   relying on PR preview versions, which upload to those Workers.
6. Landing Worker secrets (`SANITY_API_READ_TOKEN`, `SANITY_REVALIDATE_SECRET`) per Worker, including
   `academorix-web-staging`: `bash tools/scripts/secrets/sync-to-worker.sh staging staging`.

## Where things run

| Piece   | Staging                                                                          | Production                                    |
| ------- | -------------------------------------------------------------------------------- | --------------------------------------------- |
| Backend | Encore Cloud staging environment, AWS `me-central-1` (see Domains for the URL)   | Encore Cloud prod, `api.academorix.com`       |
| Console | Worker `academorix-console-staging`                                              | Worker `academorix-console`                   |
| Landing | Worker `academorix-web-staging`                                                  | Worker `academorix-web`                       |
| Mobile  | EAS `staging` profile (alias of `preview`) / channel `preview`; API = staging    | EAS `production` profile / channel            |
| CMS     | Sanity project `8h1qe8ww`, dataset `production` (shared)                         | Sanity dataset `production`                   |
| Stripe  | Test mode keys only                                                              | Live keys, only once Connect is approved      |

Config sources: `services/encore.app`, `apps/console/wrangler.jsonc`, `apps/web/wrangler.jsonc`,
`apps/mobile/eas.json`, `.github/workflows/`.

## Secrets

Two kinds, never a third (see the secrets rule): application secrets live in Encore's secret
manager per environment; developer and CI tokens live in the Infisical vault (`/agents`, `/ci`).
A human sets every value; nothing is written into a file, test or chat.

- Names come from the `secret("…")` declarations in `services/`. List them with
  `node tools/scripts/secrets/doctor.mjs` (names only) and copy values
  from Infisical into Encore with `bash tools/scripts/secrets/sync-to-encore.sh staging <encore-type>`.
- Landing Worker secrets (`SANITY_API_READ_TOKEN`, `SANITY_REVALIDATE_SECRET`):
  `bash tools/scripts/secrets/sync-to-worker.sh staging staging`.
- Mobile build-time values are non-secret `EXPO_PUBLIC_*` env on the EAS profile.

## Demo world (every non-production environment)

**Owner decisions (2026-10-04):**

- Staging — and local, dev and every preview — holds the **full demo world**: Elite Sports Academy (every module
  populated) and Ace Tennis Club, a password account for every persona, rows in every tenant-owned table of every
  service. Every role and every table can be tested end to end, by hand and by E2E agents, and every environment
  ends up with the same world.
- `--reset` is a **full wipe**: every row of every app table in every service — tenant-owned and global, real
  sign-ups and Better Auth's tables included; schema and migrations kept — then the demo world again. Append-only
  tables refuse deletion by design; their old rows stay under deleted tenant ids, unreachable. For a byte-clean
  database use `seed-env.sh local --reset` (`encore db reset --all`) locally, or reset the Encore environment's
  databases from the Encore Cloud dashboard.
- **Production is refused in code, always** — except the App Store review academy (below): the seed policy (`services/lib/seed/policy.ts`), every private seed /
  wipe endpoint (`purgeAll` re-checks the environment itself), and the ops trigger, whatever key is presented. Tests
  prove it (`lib/seed/policy.test.ts`, `lib/seed/purge-all.test.ts`, `tenancy/demo-ops.test.ts`).

| Endpoint (tenancy) | Does |
| --- | --- |
| `POST /ops/seed-demo` | queues a demo-world run (idempotent: a rerun creates no duplicates) |
| `POST /ops/reset-demo` | body `{ "confirm": "<environment name>" }` — queues a run that first deletes every row of every app table of every service (each service's private `purgeAll` in its own database: tenant by tenant inside `withTenant`, then the global tables — no RLS bypass; append-only rows such as the ledger and audit log stay under tenant ids that no longer exist, unreachable), then seeds |
| `GET /ops/seed-demo/runs/:runId` | the run's status and result: steps, accounts, and `coverage: N/N tenant-owned tables have rows` |

Guards, in order: the seed policy; a per-IP rate limit; header `X-Seed-Key` compared in constant time with this
environment's Encore secret `SeedKey` (unset or wrong → `not_found`). POSTs also need an `Idempotency-Key`. One run
at a time; the run takes minutes, so the endpoint only queues it and tenancy's worker (Pub/Sub
`demo-seed-requested`) runs it. The open developer endpoints (`/dev/seed`, `/dev/seed-world`, `/dev/seed-*`,
`/dev/sign-in`) answer only on local and the Encore development environment.

How it loads: tenancy's seed (tenants, trees, accounts, memberships, grants, teams, athletes, sessions …), then every
service's own seed called through `~encore/clients` (private `expose: false` endpoints in each service's
`demo-data.ts` / `dev-seed*.ts`, and the area seeds `tenancy/demo-world-*.ts`), so the read models are built by the
same events as in production. The run ends with a row count of every tenant-owned table (`demoCoverage` in each
service); `services/lib/seed/coverage.test.ts` fails if any is empty.

**Run it** (a human): `bash tools/scripts/seed-env.sh <local|dev|preview|staging> [--reset] [--pr <n>]`
(`tools/scripts/seed-staging.sh` = `seed-env.sh staging`). `local` uses `encore db reset --all` for `--reset` and the
open `POST /dev/seed-world`; the cloud environments use the ops trigger with that environment's `SeedKey` from
Infisical (`/services/backend`; dev and previews read the `dev` values, staging `staging`), passed on curl's stdin —
never echoed, never on a command line. `--reset` asks you to type the environment's name.

**Accounts:** `docs/DEMO-ACCOUNTS.md`. The password of every demo account is the Infisical secret
`DemoAccountPassword`; identity sets it (`identity/demo-accounts.ts`) and never logs, returns or stores it in a file.
Rotate: change it in Infisical, sync to Encore, run the seed again (the run resets the demo accounts' passwords).
Outside production no email to a demo-world address (`elite.academy`, `example.com`) is handed to Resend.

**Secrets** (names only — a human sets the values; `sync-to-encore.sh` picks both up by scanning the `secret("…")`
declarations, no change needed; it skips empty values):

| Secret | dev / preview (`dev`) | staging | production |
| --- | --- | --- | --- |
| `SeedKey` | random, 24+ characters | random, 24+ characters | random, 24+ characters (production accepts only `mode: "review"`) |
| `DemoAccountPassword` | 12–128 characters | 12–128 characters | 12–128 characters — the two App Store review accounts' password |

Add both to Infisical `/services/backend` (`dev`, `staging`, `prod`) and run
`bash tools/scripts/secrets/sync-to-encore.sh dev local,dev,pr`, `… staging <encore-type>` and `… prod prod`
**before** the deploy that introduces them.

**Determinism:** names, structure, amounts and dates come from `services/lib/seed/demo-world.ts` (a fixed-seed
PRNG; dates relative to the day of the run) and the area seeds, so every environment shows the same academies,
people, teams, sessions and money on the same relative days. Database ids are minted by the owning services
(UUIDv7) and differ between environments and after each reset — address demo records by slug, email or name, never
by id. Stable ids would need every create path to accept a caller-chosen id (see the plan below).

### Top-up: the services added after the demo world was loaded

A staging database that was seeded before a service existed has that service **empty** (the demo world loads each
service's own seed, `docs/staging.md` above). The **top-up** fills only those services, for the demo academies that
already exist, without a reset: a mode of the same run (`mode: "top-up"`, `tenancy/demo-topup*.ts`,
`lib/seed/top-up.ts`), same trigger, same `SeedKey`, same rate limit, same one-run-at-a-time rule.

**Run it** (the build lane, after the deploy that brings the services; nothing is deployed by it):

```bash
bash tools/scripts/seed-env.sh staging --top-up        # Encore `staging`
bash tools/scripts/seed-env.sh staging-aws --top-up    # Encore `staging-aws` (UAE)
```

The script reads that environment's `SeedKey` from Infisical (`/services/backend`, `staging` values) into a shell
variable and hands it to curl on stdin: never echoed, never on a command line, never in a file (the same code as the
seed; do not pass the key yourself). It queues `POST /ops/seed-demo` with `{ "mode": "top-up" }`, follows the run
(a minute or two) and prints one line per step, then `coverage: N/N top-up tables have rows`. Exit status 0 only when
every step is `ok` and no top-up table is empty. Locally: `bash tools/scripts/seed-env.sh local --top-up`
(`POST /dev/seed-world` with `{ "topUp": true }`). A top-up cannot be combined with `--reset`.

| Step | What it does | Rows |
| --- | --- | --- |
| `topup.tenants` | finds the demo academies (`elite`, `ace`, `dunes`) and their people, read only; stops the run when there is no demo academy (run the seed first) | none |
| `topup.website` | Academorix's own site (Ops > Website): four invented promotions (a live pricing-page note, a live resources banner, one waiting for a second operator, one ended) | 4 in `website_promotions` (global table) |
| `topup.site-sync` | nothing to seed: co-editing has no database, the shared draft is marketing's and lives in memory per instance | none |
| `topup.community.elite` | the Elite community, through the community's own endpoints as the demo people: 8 posts (owner, admin, branch manager, three coaches; academy, branch and team audiences), 10 comments and replies from two families and an adult athlete, 14 reactions, 7 follows, and one comment waiting in the moderator's queue (it carries the demo's reserved phone number, so the contact-details rule holds it). No child is named, no photo is used, no consent is touched | posts, comments, reactions, follows, rules acceptances, athlete facts |
| `topup.community.ace`, `.dunes` | skipped, with the reason: the community opens only where a safeguarding lead exists, which the demo gives Elite only | none |
| `topup.video.elite` | one analysed match: the played fixture of Elite's football team, run end to end through the video service as the team's head coach with a tiny placeholder file (2048 zero bytes, **not footage**) and the local fake runner's canned result (tracks, events, per-player numbers), ending in review with identities suggested only among consented athletes. No GPU, no provider, no cost | 1 match, 1 job, tracks, events, metrics (heat maps and positions while their flags are on) |
| `topup.video.ace`, `.dunes` | skipped: no played fixture of their own team (the base world's league is football) | none |
| `topup.coverage` | counts the tables the top-up fills (`TOP_UP_FILLED_TABLES`); fails the step when one is empty | none |

**What it never does:** wipe, delete or update a row; create an academy, a person, an account or a password; change a
flag, a plan or a consent; touch production (refused in code, with or without the key, by the same policy as the seed:
`seedAllowed`, `not_found`); print a secret. **Rules it keeps:** a rerun finds its own rows and adds nothing (checked by
reading first: posts by their text, comments as their author, a reaction by `mine`); an academy
whose community already has a post that is not the top-up's own is left alone, and an academy that already holds **any**
video match or analysis run (its own coach's included) is left alone too: the top-up never adds a second match beside it
or adopts one waiting for its upload; every academy row goes through the
owning service's own tenant-scoped endpoint, so tenant isolation, audit and events are the production ones.

**The one setting it writes.** The community stays closed until the academy names a moderation contact. The Elite step
sets `community.moderationContact` (academy scope) to `safeguarding@elite.academy` **only when the setting has no stored
value at all** (no row, or one a person reset to inherited): the write carries `expectedVersion: 0`, so the settings
service itself refuses it if a row appeared meanwhile. A stored value is never replaced, even a blank one or one a person
set; then the community stays paused and the step fails with `still paused: moderationContact` (the owner names a contact
in Settings > Privacy, then run the top-up again).

**Three things it will not do for you.** (0) *Video runs only on the fake runner.* The global flag `video.analysis.runner`
must read `fake` (its default); on any other value (`batch`, `rfdetr`) the step says `skipped: the video runner is ...` and
starts nothing, so a top-up never starts a real, metered job on a placeholder file. (1) *Video needs the academy's AI on.* The analysis gate asks the academy's own
AI switch with the current notice accepted (Settings > AI); the top-up never flips it, so on an academy with AI off the
step says `skipped: Academorix AI is off for this academy`. Switch it on as the owner, then run the top-up again.
(2) *Flags.* `community` and `video.analysis` are on in staging by default; where they are off the step says so and
does nothing. The price catalogue (version 1 is an operator's import; the prices are the owner's) and the providers'
wording (the rows exist from the migrations; filling them would update them) are left to Ops.

**Reading the result.** The run record says `succeeded` when every step ran; `topup.coverage` can still fail the script
(exit 1) because a top-up table is empty, for example an academy whose Academorix AI is off (video skipped) or whose
`community` or `video.analysis` flag is off. Read the step lines, not the exit status alone. When a step throws (only
`topup.tenants`, when no demo academy exists, or a service call that fails), the stored error ends with the hint to **run
the top-up again** (`seed-env.sh <env> --top-up`, it adds only what is missing), naming the step and its reason; it never
says to run `seed`, because a top-up creates no academy.

**Registered in the seed's service list.** `video-analysis` is now one of the services of the demo world (`SERVICES`,
`tenancy/demo-run.ts`), so its tenant-scoped, seed-policy-guarded `purgeSample` and `purgeReviewTenant` also run on the
"remove sample data" and App Store review refresh paths, and `purgeAll` on `--reset` (the reset guard is unchanged); none
of them is on the top-up path.

**See the result:** the printed step lines; `GET /ops/seed-demo/runs/<runId>` (same key header) for the stored result;
sign in as `reem@elite.academy` (console: Community, the moderation queue, Video, Ops > Website for the promotions
needs an operator) or `sara@elite.academy` (app: the community feed). After a `--reset` the new services are empty again
until the top-up is run again; the base `seed` does not run it.

### App Store review academy (production)

The **one** seed production allows: `POST /ops/seed-demo` with body `{ "mode": "review" }` creates or refreshes
exactly one academy, **Academorix Demo Academy** (slug `review`, `tenants.is_demo = true`), with the sign-in accounts
`review@academorix.com` (guardian) and `review-coach@academorix.com` (coach) — see `docs/DEMO-ACCOUNTS.md`. Same
guards as above (rate limit, `X-Seed-Key` = production's `SeedKey`, `Idempotency-Key`); in production every other
mode, `/ops/reset-demo` and the open `/dev/*` endpoints stay `not_found` with any key (`tenancy/demo-ops.test.ts`).

- **Refresh = replace, that tenant only.** If an academy with slug `review` exists it must be flagged `is_demo`
  (otherwise the run stops, nothing written). Each service deletes that tenant's rows through its private
  `purgeReviewTenant` — slug asserted first, `WHERE tenant_id = …` on every statement as well as `withTenant`, global
  tables untouched — then tenancy deletes the registry row (id + slug + `is_demo` in the predicate) and loads the
  review world again (new ids). A `sample_data.loaded` audit event is recorded in the new academy.
- **Excluded as a demo academy (`is_demo`):** tenancy's trial sweep; commerce's membership billing, dunning and
  wallet-credit expiry crons; marketing's campaign dispatch; the operator console's academy count (the directory
  still lists it, with `isDemo`). Mail to its other people (`review.example.com`) is never handed to Resend.

Run it (a human; read the key from Infisical `/services/backend` → `prod` → `SeedKey`, pass it on stdin, never on the
command line or in a file):

```bash
read -rs SEED_KEY   # paste production's SeedKey
printf 'X-Seed-Key: %s\n' "$SEED_KEY" | curl -sS -X POST https://api.academorix.com/ops/seed-demo \
  -H @- -H "Idempotency-Key: review-$(date +%Y%m%d%H%M)" -H 'Content-Type: application/json' \
  -d '{"mode":"review"}'
# → { runId, mode: "review", status: "queued", statusPath }; then GET statusPath with the same X-Seed-Key header
```

The run takes a few minutes. Refresh before each store submission (sessions move with the calendar).

### Plan: per-tenant sample data ("Start with sample data" / "Remove sample data")

Not built yet; the demo-world generator is shaped for it:

1. **Entry point:** `seedSampleTenant({ tenantId, size: "none" | "minimal" | "full" })` in tenancy, reusing the area
   seeds (`DemoAreaSeed(ctx)`) with a `size` on `DemoSeedContext`: `minimal` = one row per entity (one branch, team,
   athlete + guardian, session, invoice …), `full` = the Elite shape scaled to a small academy. It runs against an
   existing tenant (the founder's), as the founder's own owner grant, never creating tenants or accounts.
2. **Marker:** a per-service `sample_records (tenant_id, table_name, row_id, created_at)` registry table (RLS ENABLE +
   FORCE, `tenantTableSql`) written by each service's create path when the call carries a `sample: true` flag (one
   optional field on the internal create functions, not a column on every table). Chosen over an `is_sample` column on
   ~220 tables: one migration per service, no schema churn on product tables, and the coverage test can assert it.
3. **Removal:** `removeSampleData({ tenantId })` fans out to each service's private `purgeSample` (delete the
   registered rows inside `withTenant`, children before parents, append-only rows kept and hidden by the registry),
   publishing the same deletion / archive events as the real delete paths so read models follow.
4. **Onboarding:** the sign-up wizard offers "Start with sample data" (`minimal`), Settings offers "Remove sample
   data" (owner / admin, audited).

## Deployment sequence

1. **Backend.** Link the app to Encore Cloud once (`cd services && encore app link`), pick AWS
   `me-central-1`, sync the secrets, then push to the branch Encore Cloud builds for staging. Check
   build and rollout in the Encore Cloud dashboard; verify with the health endpoint and a sign-up.
2. **CMS.** Create the `staging` dataset and import content (`apps/studio` import scripts).
3. **Console.** Build with the strict staging env, then deploy the staging Worker:
   `pnpm --filter @academorix/console build:staging` then `wrangler deploy --env staging`
   (run from `apps/console`). The build refuses to run without `VITE_API_URL`. CI does this on every push to `main`.
4. **Landing.** `pnpm --filter @academorix/web build:cf` with the staging env, then `wrangler deploy --env staging` (CI does this on push to `main`).
5. **Mobile.** `eas build --platform android --profile preview` (iOS needs the Apple Developer account).

## Manual deploy (Actions down)

The full procedure, smoke test and deploy log: `docs/runbooks/ci-fallback.md`.

Used on 2026-10-14 to put staging on `1166b6a` while GitHub Actions failed at startup (org billing).

**Backend (Encore Cloud dashboard; the owner clicks).** academorix-xt52 → Environments → staging →
Deploy → **Commit Hash** = the full SHA of a commit that passed `pnpm ci:gate` → tick **Skip Tests**.
Tick Force Rebuild only to re-test the build pipeline.

- Every declared `secret()` must exist for the environment first, or provisioning fails with
  `secret key(s) not defined: <Name>` (2026-10-14: `ZatcaCredentialKey`, format
  `<kid>:<base64 32 bytes>`). Set it as a human (`docs/runbooks/integrations-and-secrets.md`).
- "The new deployment is not yet serving traffic" after ~4 min is a slow cold start, not a crash
  (traces showed the new revision serving 20 s later). Redeploy the same commit without rebuild.
- Encore's build log (MCP `build_logs`) shows only the dependency install; the HeroUI Pro /
  Uniwind Pro "Sign in to finish installing" lines are harmless (frontend-only packages).

**Console + landing, one script:** `bash tools/scripts/deploy-frontends.sh staging [console|web|all]`
(`prod` asks you to type the commit). It sets the public URLs, injects the Cloudflare token and the
optional public keys from Infisical `/ci`, refuses a dirty tree, and stops the landing when Google Fonts is
unreachable (fix the machine's DNS — 1.1.1.1 / 8.8.8.8 — rather than building around it). `--ensure-keys` creates the missing optional keys (`VITE_GOOGLE_CLIENT_ID`,
`VITE_POSTHOG_*`, `VITE_SENTRY_DSN`, `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_GA_ID`) in Infisical with the placeholder `__unset__` (the CLI rejects empty values; the script treats it as not set)
for a human to fill. The manual equivalent for the console:

**Worker smoke run (landing and academy websites).** Between the build and the deploy the script
runs `pnpm --filter @academorix/web smoke:cf` / `@academorix/sites smoke:cf`: the built Worker is
started under local workerd (`wrangler dev`, no network, nothing deployed), a few pages are
fetched, and the deploy stops if one does not answer (`tools/scripts/worker-smoke.mjs`). To check
by hand before a release: `build:cf`, then `smoke:cf`, for each app. `SKIP_WORKER_SMOKE=1` skips
it when the runner cannot start workerd; then do the hand check on a machine that can.

**Console (from a clean checkout of the deployed commit — a worktree at `origin/main`, never a
checkout with local edits).**

```bash
VITE_API_URL=https://staging.api.academorix.com pnpm --filter @academorix/console build:staging
cd apps/console && infisical run --silent --env=staging --path=/ci -- pnpm exec wrangler deploy --env staging
```

- The build refuses to run without `VITE_API_URL`. Production: `build:prod` with the production API
  origin, `wrangler deploy` (no `--env`), Infisical `--env=prod` — and production needs the owner's
  approval of the `production` GitHub Environment (`apps/console/figentra.yaml`).
- Infisical `/ci` holds only the `CLOUDFLARE_*` names. A hand build therefore has Google One Tap and
  PostHog off (`VITE_GOOGLE_CLIENT_ID` / `VITE_POSTHOG_*` are set by CI); the Google buttons work.
- Worker `academorix-console-staging`; uploading ~420 assets takes ~3 minutes.

**Landing (`apps/web`).** `next/font` fetches Google Fonts at build time. If `fonts.googleapis.com`
is unreachable the script stops: a webpack build with mocked fonts (#120, reverted) deployed a Worker
that answered 500. On 2026-10-14 the cause was the ISP's DNS handing out unreachable Google addresses;
DNS 1.1.1.1 / 8.8.8.8 fixed it.

## Verify

- Backend: health endpoint answers, sign-up creates an academy, `encore test` green on the commit.
- Demo world: `bash tools/scripts/seed-env.sh staging` ends with `coverage: N/N`; sign in as a few personas from
  `docs/DEMO-ACCOUNTS.md` (owner, coach, guardian) in the console and the app.
- Console and landing load, no console errors, Arabic and RTL toggles work, no fixture calls in the network log.
- The console journey in `docs/standards/release-smoke-checklist.md` passes end to end (sign-up to pickup and notification).
- Mobile preview build installs and signs in against the staging API.

## Operations

- Logs, traces, metrics, database access and rollouts: Encore Cloud dashboard (and the `encore logs`
  / `encore db shell` CLI for the linked environment).
- Worker logs: `wrangler tail --env staging`; Worker rollback: `wrangler rollback --env staging`.
- Backend rollback: roll the Encore Cloud environment back to the previous rollout from the dashboard.
- Mobile: ship a fix over EAS Update on the `preview` channel, or rebuild the previous commit.
