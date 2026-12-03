# Self-hosted staging runbook (ACA-3137, Plan B)

A fallback **staging** for while AWS has not cleared CloudFront and Fargate for `staging-aws`. One host,
**test data only**. Production is not this stack: production-selfhost (Part B of ACA-3137) is the AWS CDK app
in `RUNBOOK-PROD.md`; `README.md` is the index of both.

| File | What it is |
| --- | --- |
| `build-image.sh <sha>` | Builds `academorix-backend:<sha>` (`encore build docker --config …`) and `academorix-migrate:<sha>` |
| `scripts/prod-node-modules.mjs` | Run by `build-image.sh`: copies the backend's production dependency closure under `services/node_modules/.pnpm`, so the image carries its registry packages (Encore drops links that leave the app root) |
| `scripts/strip-tests.mjs` | Run by `build-image.sh`: removes `__tests__`, `*.test.*` / `*.spec.*` and test fixtures from the build copy of `services/`, then checks the image's own file list (`out/image-files.txt`) |
| `gen-infra-config.mjs` | Generates `out/infra-config.json`, `out/migrations.tsv`, `out/buckets.tsv`, `out/crons.json`, `out/scheduler.crontab` from the Encore metadata; `--write-docs` refreshes `app.env.example` and the list in `CRONS.md` |
| `lib/encore-meta.mjs` | Reads `encore debug meta --format proto` (pinned to Encore v1.58.8's `meta.proto`) |
| `migrate.sh`, `Dockerfile.migrate` | The one-shot migration runner (order rule, ledger, idempotent) |
| `up.sh` | Reads every value by NAME from SSM, as production's `academorix-up`: all Encore secrets under `/academorix/selfhost/staging/secrets/` into `SECRET_JSON` (tmpfs env file), the cron gateway key for the scheduler (tmpfs), the tunnel token (tmpfs, `--token-file`), the optional Sentry DSN (`/academorix/selfhost/staging/sentry-dsn`) into `.env`; then `docker compose up -d …` |
| `docker-compose.yml` | postgres (PostgreSQL 18 with pgvector, the major production's RDS runs), redis, nsqlookupd, nsqd, minio, minio-init, migrate, app, scheduler; `cloudflared` (token mode, `--token-file`) under the `tunnel` profile, which `up.sh` turns on while the tunnel token is set; `logs` (Vector → Better Stack) under the `logs` profile, on while the logs token is set |
| `staging-scheduler/` | The cron scheduler image: supercronic + `cron-call`, which POSTs `/internal/cron/<name>` to the cron gateway with the key header |
| `vector/vector.yaml` | The log shipper's config: app, scheduler and cloudflared container logs to Better Stack ("Logs to Better Stack") |
| `minio-init.sh` | Buckets, the app's own key, public read on public buckets |
| `smoke.sh` | GET-only smoke: health, deep health, Pub/Sub health, a private path stays 404, sign-in-only stays 401 |
| `compose.env.example`, `app.env.example` | NAMES only: infra values (copied to `.env`), and the 119 Encore secret names as comments (each one SSM parameter; `app.env` holds non-secret config only) |
| `cloudflare/tunnel-ingress.staging.json`, `cloudflare/access-application.json` | Front door, config only (token-mode tunnel: the ingress is set through the Cloudflare API) |
| `CRONS.md` | Every cron job, the minimum set, how the scheduler reaches them through the cron gateway |

Rules that hold everywhere below: no secret value in a file in this repository, in a command line or in a
log; the app's database role is `NOSUPERUSER NOBYPASSRLS` (RLS ENABLE + FORCE must bind it); the host opens
no inbound port (the Tunnel dials out); nothing here touches production.

## Provision (once per host)

The CTO provisions the machine (one KS host; 4 vCPU / 16 GB is plenty: see "Sizes" below).

1. Install Docker Engine with the compose plugin, AWS CLI v2, git, Node 22+, pnpm (the version in `package.json`
   `packageManager`), and the Encore CLI at the version `lib/encore-meta.mjs` pins (`v1.58.8`). The Encore
   daemon must run as one service (systemd), started from a clean environment (its `TMPDIR` must exist).
2. Clone the repository (read-only deploy key) to `/srv/academorix`.
3. In `infra/selfhost/`, make the two value files from the examples, on the host only:
   ```bash
   cd /srv/academorix/infra/selfhost
   umask 077
   cp compose.env.example .env
   for v in POSTGRES_PASSWORD DB_APP_PASSWORD REDIS_PASSWORD MINIO_ROOT_PASSWORD OBJECT_STORAGE_SECRET_ACCESS_KEY; do
     sed -i "s/^$v=.*/$v=$(openssl rand -hex 24)/" .env
   done
   sed -i "s/^MINIO_ROOT_USER=.*/MINIO_ROOT_USER=root$(openssl rand -hex 4)/" .env
   sed -i "s/^POSTGRES_USER=.*/POSTGRES_USER=academorix_admin/" .env
   ```
   `POSTGRES_USER` is the Postgres admin login (the same name as production's RDS master user). The
   migration runner takes it from there as `DB_ADMIN_USER`; nothing assumes `postgres`. A data volume made
   earlier keeps the admin it was first created with: on such a host set `POSTGRES_USER` to that name (or
   wipe, test data only).
   **No Encore secret is ever typed into a file on this host.** The app's secrets are SSM SecureStrings
   (next step), loaded by `up.sh` into `SECRET_JSON` in memory. `app.env` is optional and for non-secret app
   config only (none today); `up.sh` refuses one that holds a `SECRET_` line.
4. The app's secrets, by NAME, the same loader as production-selfhost's `academorix-up` (RUNBOOK-PROD.md §3):
   one SSM **SecureString** per Encore `secret("Name")` at `/academorix/selfhost/staging/secrets/<Name>` in
   the region `SSM_REGION` in `.env` names (`compose.env.example`; empty = **me-central-1**; `me-south-1` for
   Bahrain, where production-selfhost runs while me-central-1 is impaired, AWS notice 3 Dec, owner FIG-88;
   `SELFHOST_SSM_REGION` in the environment overrides it for one run). GCC residency: `up.sh` refuses any region but
   me-central-1 or me-south-1, with one staging exception below. The interim EU regions eu-south-1 (Milan) and
   eu-west-3 (Paris, fallback) (production only, while me-south-1 is unreachable; owner FIG-88, 3 Dec;
   RUNBOOK-PROD.md §1a) are not staging regions: `up.sh` refuses them.

   **Staging SSM in eu-north-1 (interim, TEST DATA ONLY; CTO ruling, 3 Dec).** me-central-1 is impaired, and a
   failed SSM read there stops every staging roll. Staging holds test data only, so it may keep its parameters in
   **eu-north-1**, the region of the staging box. The gate is the interim flag, in both tools:
   - `up.sh` reads eu-north-1 only with both lines in `.env`: `SSM_REGION=eu-north-1` and `INTERIM_EU=1`. It warns
     on every bring-up. eu-north-1 without `INTERIM_EU=1`, `INTERIM_EU` with any other region, and every other
     region are refused before any AWS call (`staging-up.test.ts`).
   - The sync script takes eu-north-1 only as `--stage staging --region eu-north-1 --interim-eu`. It refuses
     eu-north-1 for production with or without the flag, in every mode (`sync-to-selfhost-ssm.test.mjs`).

   Once this lands:
   1. the owner re-runs the staging sync there:
      `packages/academorix/cli/src/core/scripts/secrets/sync-to-selfhost-ssm.sh --stage staging --region eu-north-1 --interim-eu`
      (`--check` afterwards lists any name still missing). The script writes the Encore secrets only. The owner
      places the other parameters `up.sh` reads in eu-north-1 too, by the same names:
      `/academorix/selfhost/staging/secrets/CloudflareTunnelToken` (until it is there, the tunnel stays off),
      `/academorix/selfhost/staging/sentry-dsn` (optional) and `/academorix/selfhost/staging/betterstack/logs-token`
      with `…/betterstack/logs-endpoint` (optional);
   2. no grant is needed: the staging box's role already has SSM Get and `kms:Decrypt` rights
      on `/academorix/selfhost/staging/*` in eu-north-1 (CTO, 3 Dec). That is an IAM grant outside the CDK app
      (staging is compose, not CDK);
   3. on the staging host: add `SSM_REGION=eu-north-1` and `INTERIM_EU=1` to `.env`, then `./up.sh --key-only`
      must print the warning and `up: SECRET_JSON refreshed … eu-north-1)`;
   4. (ACA-3137 wave h4) to have staging say where it runs, add `ACADEMORIX_SELFHOST_REGION=eu-north-1` to `.env`
      (the staging box's region; `docker-compose.yml` passes it to the app). The app's public
      `GET /platform/residency` then answers "EU (Sweden), staging" as active (test data). The label is valid for
      the env_name `staging-selfhost` alone (`STAGING_REGION_REGISTRY`, `stagingRegionForEncoreEnv` in
      `packages/academorix/domain`); every other environment, production above all, is refused eu-north-1 (its
      residency answer is 503 unavailable, `selfhostRegionRefused`). It is in no production list, /trust page,
      residency.json or legal text, and it does not turn `residency.interimEu` on.

   Moving staging back: set `SSM_REGION=` (or `me-south-1`) and remove `INTERIM_EU` from `.env` once the GCC
   region answers again and its parameters are current. Then delete the eu-north-1 staging parameters, so that
   nothing stays outside the GCC.

   The sync script also takes the production interim EU regions only as `--region eu-south-1 --interim-eu` or
   `--region eu-west-3 --interim-eu`. `app.env.example` lists the 119 names. The owner
   fills them with **test-mode** values from the staging vault with
   `packages/academorix/cli/src/core/scripts/secrets/sync-to-selfhost-ssm.sh --stage staging [--region me-south-1 | --region eu-north-1 --interim-eu]` (never a production
   value; a provider whose parameter is absent stays off: SSM cannot hold an empty value, so `up.sh` gives every
   name declared in `src/generated/encore-resources.json` that SSM does not hold the value `""` in `SECRET_JSON`,
   exactly an empty Encore secret, and prints how many and which names, never a value). One of them is the cron gateway key
   `/academorix/selfhost/staging/secrets/CronGatewayKey`, a value from `openssl rand -hex 32` (32+ letters and
   digits): the app reads it inside `SECRET_JSON` and the scheduler gets it as `CRON_GATEWAY_KEY` (its own tmpfs env
   file), the one value both share. Give the host a read-only AWS principal (its instance role, or a named profile)
   allowed only `ssm:GetParametersByPath` on `/academorix/selfhost/staging/secrets` (and `…/secrets/*`),
   `ssm:GetParameter` on the named parameters below, and `kms:Decrypt` on their key through SSM; and install `jq`.
   Then `./up.sh --key-only` must print `up: SECRET_JSON refreshed … (<n> names …)` (it never prints a value).
   Without a readable secret or the cron gateway key `up.sh` stops before compose starts anything. The values
   live on tmpfs only (`SELFHOST_RUN_DIR`, default `/dev/shm/academorix-selfhost`: `app-secrets.env`,
   `scheduler.env`, `tunnel/token`), so **after a reboot run `./up.sh --key-only` before any `docker compose`
   command** (compose refuses to load the project while those files are missing).
   Sentry (optional, owner): the owner places the backend's DSN in the SecureString
   `/academorix/selfhost/staging/sentry-dsn` (same region and key); the host principal also gets
   `ssm:GetParameter` on that one ARN. `up.sh` writes it into `.env` as `SENTRY_DSN` and compose hands it to
   the app with the value-free tags `SENTRY_ENVIRONMENT=staging-selfhost` and `SENTRY_RELEASE=<sha>`. Unset (or
   unreadable) means Sentry off: `up.sh` prints `up: Sentry off (… unset)` once and carries on. The backend
   has no Sentry SDK today (`services/runway.yaml` `optOut.sentry`), so the DSN takes effect only once one is
   added (ADR 0008 rules: no user, IP, request body, screenshots or replay).
5. Cloudflare (CTO, outside this repo), **token mode** (a remotely managed tunnel; no credentials file, no
   local tunnel config):
   - create the tunnel `academorix-staging-selfhost` (dashboard or API) and route
     `staging-selfhost.academorix.com` to it;
   - the owner places its token in the SSM SecureString `/academorix/selfhost/staging/secrets/CloudflareTunnelToken`
     (same region and key as the cron gateway key; the host principal also gets `ssm:GetParameter` on that one
     ARN). `up.sh` reads it by name into the tmpfs file `$SELFHOST_RUN_DIR/tunnel/token` (default
     `/dev/shm/academorix-selfhost`, mode 0400) and cloudflared reads it with `--token-file`: never in `.env`, an
     environment or a command line. While it is unset `up.sh` prints `up: tunnel off (… unset)` and the
     `tunnel` profile stays off;
   - set the ingress **through the Cloudflare API**: `cloudflare/tunnel-ingress.staging.json` is the `config`
     body of `PUT /accounts/{account_id}/cfd_tunnel/{tunnel_id}/configurations`, with the CTO's own API token in
     a header file (`curl -H @<file>`), never on a command line. **The `/internal/cron/*` 404 rule comes FIRST**,
     then the API rule, then the catch-all 404; check it with `GET …/configurations` and that
     `https://staging-selfhost.academorix.com/internal/cron/x` answers 404;
   - merge the entries of `cloudflare/access-application.json` into
     `infra/cloudflare/access/envs/academorix-staging.tfvars.json` and apply them there.
6. First deploy: "Deploy a new sha" below. `./up.sh` starts `cloudflared` with the rest once the token is set.

## Deploy a new sha

```bash
cd /srv/academorix && git fetch origin && git checkout --detach <sha>
infra/selfhost/build-image.sh <sha> --stack staging   # prints: IMAGE academorix-backend:<sha> <bytes> <size>
cd infra/selfhost
sed -i "s/^APP_SHA=.*/APP_SHA=<sha>/" .env
./up.sh --key-only                             # every secret from SSM into the tmpfs env files (compose needs them)
docker compose run --rm minio-init             # new buckets, if any (idempotent)
docker compose run --rm migrate                # must print "migrate: done"; stops on any refusal
./up.sh app                                    # replaces the app container
docker compose ps app                          # wait for (healthy)
./up.sh --build scheduler                      # the new out/scheduler.crontab (minimum cron set)
./smoke.sh                                     # must print SELFHOST-SMOKE PASS
docker compose logs --since 3m scheduler       # each job: no "curl: (22)" line once the gateway is in the image
```

- `build-image.sh` makes `academorix-backend:<sha>` and `academorix-migrate:<sha>`; the compose `migrate`
  service runs exactly `academorix-migrate:<APP_SHA>` (`docker compose run --rm migrate`), never a floating
  tag. Its last lines (`ECR-TAG …`) are the three tags production pushes to its one ECR repository
  (`<sha>`, `scheduler-<sha>`, `migrate-<sha>`, RUNBOOK-PROD.md §4); staging uses the local images only.
- The self-host marker and the environment name (ACA-3982): `build-image.sh <sha> --stack staging` builds both
  images under exactly `staging-selfhost` (gen-infra-config.mjs `--env-name`, its default; any other name but
  `production-selfhost` is refused). The stack has no default: a `--stack staging` build that targets any
  name but `staging-selfhost` is refused, and so is a `--stack production` build under any name but
  `production-selfhost`, so an image for the wrong stack is never built. Every service of our own image in `docker-compose.yml` (app, migrate,
  scheduler) sets `ACADEMORIX_SELFHOST=1`, so every one-off `docker compose run --rm migrate` (with or
  without `MIGRATE_BASELINE=1`) carries it with `ACADEMORIX_SELFHOST_ENV_NAME=staging-selfhost`; migrate.sh
  also sets both itself from the name in its image and refuses when they disagree. The app reads its name
  from the image only; compose's `app` also passes `ACADEMORIX_SELFHOST_ENV_NAME=staging-selfhost`, and the
  boot check refuses when the image's name differs, so an image built under another name
  (`production-selfhost`) refuses to boot here.
- `build-image.sh` reads the infra config from **that sha's** metadata, so a new database, topic, bucket or
  secret is picked up. A new secret also needs its SSM parameter `/academorix/selfhost/staging/secrets/<Name>`
  (`app.env.example` lists the names; `sync-to-selfhost-ssm.sh --stage staging <Name>`).
- A new bucket also needs its `<bucket>.minio` alias in `docker-compose.yml`; the generator refuses to run
  until it is there ("New bucket").
- Keep the last two `academorix-backend:*` / `academorix-migrate:*` tags for roll back; remove older ones
  with `docker image rm academorix-backend:<old sha> academorix-migrate:<old sha>`.

## Roll back

Migrations are additive in this repository, so the previous image runs on the newer schema:

```bash
cd /srv/academorix/infra/selfhost
sed -i "s/^APP_SHA=.*/APP_SHA=<previous sha>/" .env
./up.sh app && docker compose restart scheduler && ./smoke.sh
```

Do **not** run the previous sha's `migrate` (it has nothing to apply and is harmless, but it proves
nothing). If a migration itself was the fault, restore the database dump taken before the deploy
(`docker compose exec postgres sh -c 'pg_dumpall -U "$POSTGRES_USER"' > /srv/backups/<date>-<sha>.sql` is the pre-deploy
step to add once real testers depend on the data), or wipe (test data only).

## Logs to Better Stack

The `logs` service (Vector, `vector/vector.yaml`) ships the container logs of `app`, `scheduler` and
`cloudflared` (the services labelled `academorix.logs: ship`) to a Better Stack logs source over HTTPS. Each
event is the line as the container wrote it, plus the service name, stream and time: no container labels,
ids, image, host name or environment, and no request body (the app logs none). Postgres, Redis, MinIO, NSQ
and the one-shot jobs are never shipped.

- **By NAME, owner places the values:** the source token in the SSM SecureString
  `/academorix/selfhost/staging/betterstack/logs-token` and the ingest URL (no token in it) in the SSM String
  `/academorix/selfhost/staging/betterstack/logs-endpoint` (`https://…`), same region and key as the secrets;
  the host principal gets `ssm:GetParameter` on both ARNs.
- `up.sh` writes the token into the tmpfs file `$SELFHOST_RUN_DIR/logs/token` (mode 0400); Vector reads it as
  `SECRET[betterstack.token]` (directory secret backend), never an environment variable or a command line.
  The URL goes into `.env` as `BETTERSTACK_LOGS_ENDPOINT`. With both set `up.sh` prints
  `up: logs to Better Stack on (…)` and turns the `logs` profile on; otherwise it prints `… off` and the
  stack starts without shipping.
- Vector reads the logs through the Docker socket (mounted read-only, the container in the socket's group,
  read-only root, no port): that socket is its only host access.
- Check: `docker compose logs --since 5m logs` shows no `ERROR`; the Better Stack source shows `service`
  `app` / `scheduler` lines.

## PostgreSQL 18

The compose database is PostgreSQL 18 (`pgvector/pgvector:*-pg18`), the major production-selfhost's RDS
runs; the migration image's psql is 18 too. Its data volume is mounted at `/var/lib/postgresql` (the 18+
image layout). A volume made by an older major cannot be opened by 18: on this test-data stack the move is
a wipe (below), never an in-place start.

## Wipe

Test data only, so a wipe is the normal repair for a broken stack:

```bash
cd /srv/academorix/infra/selfhost
docker compose --profile tunnel down --volumes   # removes postgres, redis, nsq, minio data
./up.sh postgres redis nsqlookupd nsqd minio
docker compose run --rm minio-init && docker compose run --rm migrate && ./up.sh app scheduler
```

## Rotate the cron gateway key

The CTO overwrites the SecureString `/academorix/selfhost/staging/secrets/CronGatewayKey` with a new
`openssl rand -hex 32` value (outside this repo; never on a shared screen or in a ticket). Then, on the host:

```bash
cd /srv/academorix/infra/selfhost
./up.sh app scheduler                          # reads the new value by name; both containers restart with it
```

## Care files (no virus scanner here)

This stack has no upload scanner. The app's self-host guard (ACA-3142) refuses care-file uploads unless
the staging override says otherwise:

- `ACADEMORIX_ALLOW_CARE_UPLOADS_WITHOUT_SCANNER` in `.env` is empty by default. Empty means the staging
  self-host refuses every care-file write, exactly like production. The app logs an error naming
  `files.careFiles.requireScanner`.
- Exactly `staging` lets care-file uploads follow the flag `files.careFiles.requireScanner` without a
  scanner: OFF lets them through, ON or unreadable refuses them. Any other value counts as empty. Test data
  only. The setting is recorded in the host's `.env`, so `grep ^ACADEMORIX_ALLOW_CARE .env` shows which mode
  the host is in.
- Switch modes by changing that line in `.env`, then `./up.sh app`. Compose passes the variable through
  (`docker-compose.yml`, app service).
- Production-selfhost has no such switch. `academorix-up` refuses to start unless the flag is ON, and the
  app ignores the override there (RUNBOOK-PROD.md §8.6).

## Migrations: how the runner keeps the order rule

- Same bookkeeping as Encore: each database has `schema_migrations(version, dirty)`; files above the version
  run in number order, each with its version bump in one transaction.
- Encore skips any migration numbered at or below the applied version (the 29 Nov migration-order gate).
  The runner refuses instead: the ledger database `selfhost_migrations` records every file it applied, and
  a file at or below a database's version that the ledger lacks stops the whole run **before** anything is
  applied, naming `db:number`.
- **Below deployed:** renumber the named migration above that database's current version on the branch
  (`docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d <db> -tAc "select version from schema_migrations"'`),
  rebuild, redeploy.
- **Dirty database:** only after a crash in the middle of a file. Look at what the file did, finish or undo
  it by hand, then `UPDATE schema_migrations SET dirty = false` in that database.
- **Adopting an existing database** (a restore from elsewhere: version set, no ledger): run once with
  `MIGRATE_BASELINE=1 docker compose run --rm migrate`. Never on a fresh stack.

## Sizes and start-up memory

Measured on box 2 (`academorix-box2`) for development `7ddf3dbaec`:

| What | Value |
| --- | --- |
| Databases / migrations | 49 / 646; a fresh apply takes about 48 s; a re-run applies 0 |
| Topics / subscriptions (NSQ) | 138 / 337 |
| Cache clusters (Redis db 0, 1) | `academorix`, `academorix-strict` |
| Buckets | `account-exports`, `care-files` (private), `brand-assets` (public) |
| Secrets (env names) | 119 |
| Cron jobs | 168, all private; the scheduler runs the 14 of the minimum set (CRONS.md) |
| Backend image size | 2.1 GB (2,179,276,279 bytes, box 2, 2 Dec, sha a433f5be02): node:22-slim + the production dependency closure (25 registry dependencies, 920 store entries, 1.2 GB). The whole virtual store under `services/` made 6.3 GB; without either the app crash-looped |
| App memory at start-up | about 490 MiB of the 4 GiB limit (`smoke.sh` prints it) |

## Known limits

- The image runs no cron job itself: the compose `scheduler` calls the cron gateway (CRONS.md). Until the
  gateway (`services/platform/cron-gateway`) is in the deployed sha, every call answers 404 and the minimum
  set's sweeps and relays don't run.
- MinIO's own images left Docker Hub and quay.io in 2025; the compose file uses the maintained community
  build `pgsty/minio`. The R2 option (`gen-infra-config.mjs --profile r2`) avoids it.
- Encore 1.58.8 reads `object_storage[].access_key_id` as a plain string, so the access key ID is baked
  into the image (`--s3-access-key-id`, default `academorix-app`); only the secret key is a runtime value.
- `encore build docker` must run in a `git archive` export, never a git worktree (it spins on a worktree's
  `.git` file); `build-image.sh` does that.
- `encore build docker` copies only the app root (`services/`) and drops every link that leaves it, and pnpm
  links `services/node_modules/<dep>` into the root virtual store. `build-image.sh` therefore runs
  `scripts/prod-node-modules.mjs` after the install: the backend's `dependencies` (no devDependencies) and
  everything they reach are copied under `services/node_modules/.pnpm`, the layout `pnpm deploy --prod`
  makes. A package the bundle imports at run time that the backend does not declare would be missing, so
  `smoke.sh` after every build is the check. On a build box without registry access, `INSTALLED_TREE=<an
  installed checkout with the same pnpm-lock.yaml>` hard-links its node_modules instead of installing.
- No test code or test fixture ships: `build-image.sh` runs `scripts/strip-tests.mjs` on its build copy of
  `services/` before `encore build docker` (folders `__tests__`, `__fixtures__`, `__mocks__`,
  `contract-fixtures`, `src/contracts/testing`; files `*.test.*`, `*.spec.*`, `*.fixture.*`,
  `test-fixtures.*`), then lists the built image's files (`docker export`, every layer) into
  `out/image-files.txt` and fails on any test path there. "Fixture" in runtime code means a sports fixture
  or the fake adapters' data (`reschedule-fixture.action.ts`, `video-fixture.ts`,
  `content-fixture.function.ts`): those stay. A test file that runtime code imports stays too, named in
  `RUNTIME_IMPORTED` (today `platform/tenancy/src/__tests__/fake-brand.ts`). `pnpm test`
  (`src/__tests__/image-contents.test.ts`) proves on the tree that no kept file imports or reads a stripped
  one, and checks `out/image-files.txt` when a build left it. Packages inside `node_modules` are left as
  published.
