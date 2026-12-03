# infra/selfhost: Plan B self-hosted backend (ACA-3137)

The Academorix Encore backend run outside Encore Cloud, as a fallback. Two environments share this
folder and its tools. **Nothing here is applied from the repository**: staging is brought up by the CTO
on its host, and production needs the owner's own word (`RUNBOOK-PROD.md` §10).

| Environment | Shape | Runbook | Crons |
| --- | --- | --- | --- |
| **staging-selfhost** (Part A) | docker compose on one KS host, test data only | [`RUNBOOK.md`](RUNBOOK.md) | [`CRONS.md`](CRONS.md) |
| **production-selfhost** (Part B) | AWS CDK app in one GCC region (KS account; `-c region=`, required, no default, **production in me-south-1, Bahrain**, while me-central-1 is impaired; **interim: eu-south-1, Milan (eu-west-3, Paris, as fallback), with `-c interimEu=true`** while me-south-1 is unreachable, outside the GCC, RUNBOOK-PROD.md §1a): VPC, RDS, ElastiCache, SNS/SQS, S3, one EC2 host behind a Cloudflare Tunnel; the assistant's inbound mail through SES Mail Manager in the same region, off unless `-c mailInboundAddress=` (§11) | [`RUNBOOK-PROD.md`](RUNBOOK-PROD.md) | [`CRONS-PROD.md`](CRONS-PROD.md) |

## Crons: one design for both

Encore's self-host image runs no cron job and every cron endpoint is private, so a scheduler (supercronic)
calls ONE key-guarded endpoint, `POST /internal/cron/:name` in `services/platform/cron-gateway` (CTO yes,
2 Dec). The gateway dispatches only when the app runs with `ACADEMORIX_SELFHOST=1` **and** the
`X-Academorix-Cron-Key` header matches the Encore secret `CronGatewayKey`; on Encore Cloud the marker is
never set, so the path answers `not_found`. The Tunnel refuses `/internal/cron/*` in both environments.

| | staging-selfhost | production-selfhost |
| --- | --- | --- |
| Marker | compose `ACADEMORIX_SELFHOST: "1"` on every service of our own image: `app`, `migrate`, `scheduler` | `academorix-up`: app and scheduler `docker run … -e ACADEMORIX_SELFHOST=1` (`SELFHOST_MARKER`, `src/config.ts`); the migrate one-off too (RUNBOOK-PROD.md §4 step 4) |
| Environment name (ACA-3982) | baked into both images by `build-image.sh <sha> --stack staging` (exactly `staging-selfhost`; the stack has no default and a build for one stack under the other's name is refused); the app reads it from its image, no variable sets it; the app's boot check and `migrate.sh` both refuse when `ACADEMORIX_SELFHOST_ENV_NAME` (compose: `staging-selfhost`) is set to another name | `build-image.sh <sha> --stack production --env-name production-selfhost` (refused under any other name); `academorix-up` (app) and the migrate one-off pass `-e ACADEMORIX_SELFHOST_ENV_NAME=production-selfhost` |
| Key (SSM SecureString, by NAME) | `/academorix/selfhost/staging/secrets/CronGatewayKey`, read by `up.sh` with every secret into `SECRET_JSON` (tmpfs) and the scheduler's tmpfs env file | `/academorix/selfhost/production/secrets/CronGatewayKey`, read by `academorix-up` into `SECRET_JSON` and a tmpfs curl config |
| Scheduler | `staging-scheduler/` (the D7 minimum set) | `scheduler/` (all crons, `scheduler/crontab`) |

## Tools (one of each)

| Tool | What it does | Used by |
| --- | --- | --- |
| `scripts/encore-resources.mjs` | The one Encore resource inventory (databases, topics, subscriptions, buckets, caches, secret NAMES, crons) scanned from `services/` into `src/generated/encore-resources.json`; `--check` fails when stale | production CDK app, `scheduler/crontab`, `CRONS-PROD.md` |
| `gen-infra-config.mjs` (+ `lib/encore-meta.mjs`) | The Encore runtime infra config, migration plan, bucket list and staging crontab, from `encore debug meta` | `build-image.sh`, staging compose |
| `build-image.sh` | `encore build docker` in a `git archive` export, plus the migration image | both |
| `scripts/prod-node-modules.mjs` | Makes `services/node_modules` self-contained (production dependency closure under it) before `encore build docker` | `build-image.sh` |
| `scripts/strip-tests.mjs` | Keeps test code and test fixtures out of the image: strips the build copy of `services/`, checks the image's file list | `build-image.sh`, `src/__tests__/image-contents.test.ts` |
| `migrate.sh`, `Dockerfile.migrate` | The one-shot migration runner (order rule, ledger) | both |
| `scripts/scheduler-crontab.mjs` | `scheduler/crontab` from the inventory; `--check` | production |
| `up.sh` | Staging bring-up: every Encore secret from SSM by path into `SECRET_JSON` (tmpfs, like production's `academorix-up`), tunnel token and cron key on tmpfs, then `docker compose up -d` | staging |

## Checks

```bash
node infra/selfhost/scripts/encore-resources.mjs --check     # inventory current
node infra/selfhost/scripts/scheduler-crontab.mjs --check    # production crontab current
pnpm --filter @academorix/infra-selfhost typecheck           # CDK app
SELFHOST_REGION=me-central-1 pnpm --filter @academorix/infra-selfhost synth # offline synth, placeholder account (the region is required, no default)
SELFHOST_REGION=me-south-1 pnpm --filter @academorix/infra-selfhost synth   # the same in me-south-1 (production)
SELFHOST_REGION=eu-south-1 SELFHOST_INTERIM_EU=true pnpm --filter @academorix/infra-selfhost synth  # interim EU, Milan (warns: outside the GCC)
SELFHOST_REGION=eu-west-3 SELFHOST_INTERIM_EU=true pnpm --filter @academorix/infra-selfhost synth   # interim EU fallback, Paris
pnpm --filter @academorix/infra-selfhost test                # IAM assertions at synth for the three regions (boundary, no wildcard Allow, per-stage SSM, kms:ViaService, exact parameter read list, optional sentry-dsn); region and AZs (GCC only, no me-central-1 string in a me-south-1 synth); image contents (no tests or test fixtures); mail ingress (off without `-c mailInboundAddress=`, in the stack's region, no Lambda)
```

**Region (GCC only).** The CDK app takes `-c region=me-central-1|me-south-1` (required, no default: without it the synth is refused; anything else
is refused). Production runs in **me-south-1 (Bahrain)** while AWS reports me-central-1 unable to reliably support
customer applications (AWS notice, 3 Dec; owner FIG-88). The AZs (`-c azs=`), sizes (`-c instanceType=`,
`-c rdsInstanceType=`, `-c cacheNodeType=`) and PostgreSQL major (`-c pgMajor=`) are context too, defaults
unchanged: RUNBOOK-PROD.md §1. The shell tools follow the same rule: `bootstrap/bootstrap.sh <region>` (required, no default),
`build-image.sh` (`SELFHOST_REGION`), `up.sh` (`SSM_REGION` in `.env`) and `sync-to-selfhost-ssm.sh --region`.

**Interim EU regions (owner ruling via the CTO, FIG-88, 3 Dec).** me-south-1 is unreachable and me-central-1 is
impaired, so production goes to **eu-south-1 (Milan)**, the owner's choice, for now, with **eu-west-3 (Paris)** kept
as the fallback. Both are outside the GCC, and every tool refuses either without an explicit flag:
`-c interimEu=true` (CDK), `bootstrap.sh eu-south-1 --interim-eu`, `sync-to-selfhost-ssm.sh --region eu-south-1
--interim-eu`, `build-image.sh` with `INTERIM_EU=1`, and the edge reader's `INTERIM_EU` var (Paris: the same with
eu-west-3). With the flag, each tool warns loudly, naming the region. The owner signed the interim EU package
(FIG-88, 3 Dec): personal data is served from the EU under it. eu-south-1 is an opt-in region, enabled for the account first. `up.sh` (staging) refuses
both. Staging alone (test data only; CTO, 3 Dec) may keep its SSM parameters in eu-north-1, the staging box's
region: `SSM_REGION=eu-north-1` with `INTERIM_EU=1` in `.env`, and `sync-to-selfhost-ssm.sh --stage staging --region
eu-north-1 --interim-eu`; production is refused eu-north-1 in every combination (RUNBOOK.md Provision 4). The bootstrap IAM policies come in two pairs: the default pair (`bootstrap/selfhost-boundary.json`,
`bootstrap/cdk-execution-policy.json`) allows the GCC regions only; `bootstrap.sh <eu> --interim-eu` applies the
EU-interim pair (`*-eu-interim.json`), which adds the two EU regions. The gap, the opt-in and vCPU notes: RUNBOOK-PROD.md §1a; the move back to GCC (`bootstrap.sh <gcc> --prepare-move-back` for the Gulf toolkit under the EU-interim pair, data first, then the EU teardown through the bootstrap roles with `-c euTeardown=true -c moveBack=true` (interim EU only; protections and RETAIN off, `src/teardown.ts`; no custom resource or Lambda, so every EU bucket is emptied by name before `cdk destroy`), the deletion check, the EU toolkit stack and its staging bucket deleted, `bootstrap.sh <gcc> --move-back` last; a GCC bootstrap is refused while the EU bootstrap is in place, and every Gulf run that checks the EU fails closed if eu-south-1 is disabled): §1b.

No value is ever written into this folder: `.env` (infra values) and `app.env` (non-secret config) stay on the
host (git-ignored); the Encore secrets are read by NAME from SSM into `SECRET_JSON` on tmpfs on both hosts; the tunnel
token is read by NAME from SSM into a tmpfs file on both hosts (token mode, `--token-file`); production values
live in SSM / Secrets Manager and are read by NAME.
