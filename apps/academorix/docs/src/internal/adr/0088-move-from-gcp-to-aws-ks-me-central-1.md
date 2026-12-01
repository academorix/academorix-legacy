# 0088 — Move from GCP to AWS (KS, me-central-1): every Encore environment and every self-managed piece leaves Google Cloud for the KS account in the UAE

- Status: Proposed. The owner decided the move on 1 Dec 2026 (~11:45Z, through the CTO: "we will migrate all
  things from Google to AWS"). This ADR plans it; nothing is created, copied or switched by it. It lands after
  the Window B merge.
- Date: 2026-12-01
- Deciders: the owner (the decision); Idris (CTO, the brief and the data-loss question to the owner); drafted by
  Claude
- Supersedes (once accepted): the "interim home" status of Google Cloud in `runway.yaml` (accounts `gcp-prod`,
  `gcp-staging`, `figentra-ops`) and `services/runway.yaml` (production-gcp, staging-gcp); the storage region of
  [ADR 0073](0073-video-analysis-cpu-doha.md) (Doha becomes the UAE). It does not change
  [ADR 0044](0044-platform-infrastructure-self-hosted-ops.md) (its AWS stacks already target the KS account) or
  [ADR 0046](0046-regional-cells-data-residency.md) (one Encore environment per region still holds).
- Builds on: the first-time setup in
  [uae-environment-checklist.md](../runbooks/uae-environment-checklist.md) (steps 1 to 15, the cost tables),
  [backups-and-restore.md](../runbooks/backups-and-restore.md), [gcp-infra.md](../runbooks/gcp-infra.md),
  [gcp-vision.md](../runbooks/gcp-vision.md), [infisical.md](../runbooks/infisical.md) and the
  migration-order gate (`packages/academorix/cli/src/core/scripts/check/migration-order-lib.mjs`).
- Linear: FIG-88 (the decision log); ACA-96 ("6.1 Recreate staging and create production in the UAE account
  (KS)", Done on 30 Nov, although no `staging-aws` or `prod-aws` environment exists in Encore today, see
  section 1.1). No new issue is invented here; the follow-ups in section 9 go to the orchestrator.
- Runbook: [gcp-to-aws-cutover.md](../runbooks/gcp-to-aws-cutover.md) (steps only).

## Context

- **Production and staging run on Google Cloud today.** Encore Cloud deploys the backend into the project
  `academorix-prod` (me-central1, Doha) as the Encore environment `production-gcp`, and into
  `academorix-staging` (europe-west1) as `staging-gcp` (`runway.yaml` lines 19 to 26 and 51 to 64;
  `services/runway.yaml` lines 61 to 81). The KS account in AWS me-central-1 was always the planned UAE home
  ("the exit is 'as soon as aws done'", `runway.yaml` line 23).
- **Google Cloud billing has been closed since 30 Nov 16:25Z** (CTO brief). A read-only `HEAD` on
  `https://api.academorix.com/` and on the `staging-gcp` host answered `503` on 1 Dec at 11:41Z. Whether the
  projects' data can still be read, and for how long, is the open data-loss question the CTO has put to the
  owner (section 5, B1).
- **The backend's code already knows the AWS names.** `.github/workflows/backend.yml` accepts
  `PROD_ENCORE_ENV=prod-aws` (lines 586 to 605 and 688 to 692) and `env=staging-aws` (lines 128 to 132); the
  Infisical sync already lists `staging-aws` and `prod-aws` (infisical.md, line 66). The AWS stacks of
  `infra/platform` (CI roles, security, upload scan, budgets, status page, registry, CI cache, ops tools) are
  pinned to the KS account and me-central-1 (`infra/platform/runway.yaml` lines 28 to 40).
- **The first `staging-aws` failed on CloudFront** and was deleted on 18 Nov (uae-environment-checklist.md,
  "What stays as it is"): Encore reached me-central-1, but the new account was not yet allowed to create the
  CloudFront distribution Encore makes for the public `brand-assets` bucket.

## Decision

### 1. Inventory: everything on Google Cloud

Sources were read on 1 Dec 2026 on the Window B FINAL tip `db1508db99`, and through Encore Cloud's read-only
listing (infrastructure graph, secret NAMES; no value was read). "Encore" means Encore creates and owns the
resource; "self" means our Terraform or a person does.

#### 1.1 Encore-managed (environments `production-gcp` and `staging-gcp`)

| Item | production-gcp | staging-gcp | Managed | Source |
| --- | --- | --- | --- | --- |
| Compute: Cloud Run, one Encore container with every service | 47 services | 50 services (adds `mediaday`, `handshake`, `oversight`) | Encore | Encore infra listing, compute_clusters |
| Postgres: one Cloud SQL instance per environment, one logical database per `SQLDatabase` | 43 databases (47 services minus `live`, `presence`, `site-sync`, `studio-sync`, which have none) | 46 databases | Encore | 47 `new SQLDatabase(...)` on the tip (`services/**/src/database/database.ts`); instance `academorix-xt52-f43f4bee` (backups-and-restore.md, line 14). The listing's `sqlservers` field came back empty, so the counts are from code × the deployed service list |
| Redis: 2 Memorystore instances | `academorix` (allkeys-lru, over 100 keyspaces), `academorix-strict` (noeviction, 4 keyspaces) | same declarations | Encore | Encore infra listing, redis_clusters; `services/platform/service-kit/cache-cluster.ts` lines 4 and 14 |
| Buckets: 3 GCS buckets | `care-files` (private), `account-exports` (private), `brand-assets` (public) | the same three | Encore | Encore infra listing, buckets; `services/platform/files/src/infra/buckets.ts` lines 8 and 15; `services/id/identity/src/infra/buckets.ts` line 4 |
| Pub/Sub | 127 topics, 282 subscriptions, all at-least-once (no exactly-once, no ordering) | — | Encore | Encore infra listing, topics |
| Cron jobs | 116 jobs (every 1 minute to daily) | — | Encore (Encore calls the endpoint) | Encore infra listing, cron_jobs |
| Secrets | 124 secret names; 107 bound to the `production-gcp` environment id, 17 to the selector `type:production` | per environment | Encore (values from Infisical) | Encore `secret_list` (names, selectors, dates only) |
| Backups | Cloud SQL automated backups, 30 kept, PITR 7 days, in me-central1 | — | Encore defaults, checked by hand | backups-and-restore.md, lines 18 to 23 |
| Custom domain | `api.academorix.com` (DNS-only CNAME to `custom-domain.encr.app`) | `staging.api.academorix.com` | Encore + Cloudflare DNS | `infra/cloudflare/README.md` line 220 |

Encore Cloud lists no `staging-aws` or `prod-aws` environment today (environments: `development`, `pr:1087`,
`production-gcp`, `staging-gcp`).

#### 1.2 Self-managed on Google Cloud (outside Encore)

| Item | Where | State | Managed | Source |
| --- | --- | --- | --- | --- |
| Upload scanner `academorix-scan` (ClamAV on Cloud Run, reads `care-files`) | academorix-prod me-central1; academorix-staging europe-west1 | Terraform root, applied through `infra-gcp.yml` | self | `infra/gcp-app/main.tf` line 5, `infra/gcp-app/scan/main.tf` lines 17 to 23, `infra/gcp-app/runway.yaml` |
| Cloud Vision API (SafeSearch for community photos, metadata-server token) | academorix-prod | enabled by Terraform | self + code | `infra/gcp-app/vision-api.tf` line 10; `services/community/community/src/modules/feed/services/image-scan/safesearch.ts` lines 22 to 24 |
| Cloud Monitoring alert: safeguarding routing backlog (`safety-dsl-rota` oldest unacked age) to Better Stack | academorix-prod | plan only until the channel exists | self | `infra/gcp-app/monitoring.tf` lines 15 to 40 |
| Vision engine: video, eval and models buckets (CMEK, KMS key ring), CPU Cloud Run job (me-central1), GPU Cloud Run job (europe-west4, us-central1 fallback), 2 Artifact Registry repositories | academorix-staging, academorix-prod | **code only, nothing applied** (gcp-vision.md, Status) | self | `infra/gcp-vision/storage.tf` lines 10, 160, 219; `main.tf` lines 99 to 178; `job.tf` lines 3 and 45; `gpu.tf` lines 45 and 77 |
| Vision code bound to Google: GCS JSON API store, Cloud Run Admin API client, both keyless through the metadata server | services `files`, `video-analysis` | in code | code | `services/platform/files/src/modules/files/functions/gcs-video.function.ts` lines 59 and 119; `services/vision/video-analysis/src/modules/cloudrun/functions/cloudrun-client.function.ts` line 52 |
| Figentra ops tools (GlitchTip, Chatwoot, Twenty): Cloud SQL (Postgres 16), Memorystore, VPC + private services access, global HTTPS load balancer with Cloudflare-only Cloud Armor, Certificate Manager, Secret Manager (names only), Cloud Run services, a Cloud Run job + Cloud Scheduler job (`figentra-chatwoot-retention`) | project figentra-ops, me-central1 | applies only while `FIGENTRA_OPS_APPLY` is `true`; whether it was ever applied is not in the repository | self | `infra/figentra-ops/database.tf` line 9, `redis.tf` line 23, `network.tf`, `lb.tf` lines 40 to 218, `main.tf` lines 90 to 140, `chatwoot/main.tf` lines 267 and 403 |
| Terraform state buckets | `academorix-prod-tfstate`, `figentra-ops-tfstate` (and the staging one) | live with the projects | self | `infra/*/envs/*.gcs.tfbackend` |
| Workload Identity Federation (GitHub OIDC to deploy / plan service accounts, per project) | the three projects | made by `infra/gcp-bootstrap.sh` and `infra/gcp-vision/scripts/bootstrap.sh` | self | `infra/gcp-app/runway.yaml` lines 37 to 49; `.github/workflows/infra-gcp.yml` lines 33, 174, 274, 351, 432 |
| Project APIs and custom IAM roles (run, sqladmin, redis, secretmanager, artifactregistry, compute, servicenetworking, cloudscheduler, iam, sts, storage …) | the three projects | made by the bootstrap | self | `infra/gcp-bootstrap.sh` line 160; gcp-infra.md, section "APIs" (line 359) |
| CI workflows | `infra-gcp.yml`, `infra-gcp-vision.yml` | in the repository | self | `.github/workflows/` |
| Runbooks that are Google-only | gcp-infra, gcp-vision, gcp-glitchtip, gcp-chatwoot, gcp-twenty, gcp-ops-cost, backups-and-restore | in the repository | docs | `apps/academorix/docs/src/internal/runbooks/` |

**Not found:** BigQuery (no reference anywhere in the repository; a billing export, if one exists, would be
in the console only: open question Q7). Google Secret Manager holds only the figentra-ops secrets; the
backend's secrets are Encore's. DNS is on Cloudflare, not Cloud DNS.

### 2. AWS target: Encore on AWS in the KS account, me-central-1

Two Encore environments, created in Encore Cloud and connected to the KS account, both in me-central-1, with
the names CI already uses: **`staging-aws`** (test and synthetic data only) and **`prod-aws`** (production).
`STAGING_ENCORE_ENV=staging-aws` and `PROD_ENCORE_ENV=prod-aws` then make them the CI targets (backend.yml).

What Encore creates per environment (Encore's [AWS infrastructure page](https://encore.dev/docs/platform/infrastructure/aws)
and [infrastructure overview](https://encore.dev/docs/platform/infrastructure/infra), read 1 Dec 2026):

| Need | AWS (Encore) | Our choice |
| --- | --- | --- |
| Compute | ECS on **Fargate**, or EKS (chosen when the environment is created) | **Fargate**: no nodes to run, matches the one-container model on Cloud Run |
| Network | one VPC per environment over two AZs, ALB, NAT gateway | as Encore makes it |
| Postgres | Amazon RDS (or Aurora): "All the databases your application declares live on the environment's one database server"; default `db.m5.large`, 7-day backups, encrypted, deletion protection | **one RDS PostgreSQL instance per environment, one logical database per service** (below) |
| Redis | ElastiCache for Redis, Multi-AZ replication, ACLs; starts at `cache.m6g.large` | right-size (section 7); the strict cluster keeps `noeviction` |
| Object storage | S3 buckets with unique names, per-service permissions; **CloudFront** in front of public buckets | `care-files`, `account-exports` private; `brand-assets` public behind CloudFront. The signed-URL model does not change: private objects are read and written only through short signed URLs the service makes |
| Pub/Sub | SNS topics + SQS queues, dead-letter queues | 127 topics, 282 queues; all at-least-once, which SNS/SQS gives |
| Cron | "Encore Platform Managed": signed HTTP calls to the endpoint, no infrastructure | **not EventBridge**: Encore calls the 116 cron endpoints itself, as it does on GCP |
| Secrets | AWS Secrets Manager, injected at runtime | the **same 124 names**; values from Infisical by the existing sync, set by the owner (section 5, B5) |

**Postgres: one instance with per-service databases (recommended) or one instance per database.**

- *One instance (recommended).* It is Encore's model on AWS (the sentence quoted above); there is no Encore
  setting for a server per database. Isolation stays where it is today: a logical database per service, its
  own roles, row-level security `ENABLE` + `FORCE` (44 service folders' migrations use `FORCE ROW LEVEL
  SECURITY`), and the special-category services (`medical`, `safety`) in their own databases. Cost: one
  instance (section 7). Trade-off: one blast radius and shared CPU and connections for 43 to 47 databases; a
  noisy service can slow the others; a restore is per instance (a point-in-time restore of one database means
  restoring the instance and copying that database back).
- *One instance per database.* Strongest isolation, a restore per service. Not offered by Encore's AWS model
  (it would mean databases Encore does not manage, so no migrations, no roles, no gate), and about 43 small
  instances, each billed by the hour with its own storage and backups, cost several times one. Rejected.

**Residency.** Personal and special-category data are stored in me-central-1 only: RDS, ElastiCache, S3 and
Secrets Manager of `prod-aws`. Cloudflare-first is unchanged: Cloudflare runs everything that stores no
personal data and the edge (Workers, maintenance mode, Access); signed-in AI stays in Encore. Allowed
processing outside the UAE stays as decided (AI in the EU or the US, `runway.yaml` line 115; the GPU, section
6). What leaves me-central-1, as on GCP: CloudFront serves the public `brand-assets` bucket (academy logos)
from its global edge; Encore's own traces and logs are on Encore's platform (where is open question Q3, already
raised in uae-environment-checklist.md, rule 2).

**Encore's support for me-central-1.** Encore's pages do not list supported AWS regions; you pick the region
when you connect the account ([own cloud](https://encore.dev/docs/platform/deploy/own-cloud)). The deleted
`staging-aws` got as far as CloudFront in me-central-1, so the region works up to that step. Known limits:
me-central-1 is an opt-in region (the checklist checks `get-region-opt-status`, step 1); `cache.m6g.large`,
Encore's starting cache node, has **no ElastiCache price in me-central-1** (uae-environment-checklist.md,
section (b)), so the cache must be sized to a node type offered there; the connection needs an IAM role with
an external ID ("Require external ID", own-cloud page). Encore is asked to confirm full support (Q1).

### 3. Data plan

**Principle: same commit, schema by Encore, data by us.** `prod-aws` is first deployed at **the exact commit
running on production-gcp** (`a69f0d87c1`, deployed 28 Nov 20:01Z, Encore `env_list`), with no data. Encore
creates every database, its roles and the full schema by running every migration, so ownership, grants, RLS
policies and `schema_migrations` are Encore's own. Only rows are then copied. Encore records one version per
database in `schema_migrations` and runs only higher numbers (`migration-order-lib.mjs` lines 4 and 423), so
both sides must show **the same version and `dirty = false`** for every database before the copy, and again
after it; `schema_migrations` itself is not copied.

**Postgres, per database:**

1. Inventory: database list, size, largest tables (`pg_database_size`, `pg_total_relation_size`); extensions in
   use (`btree_gin`, `ltree`, `pg_trgm`, `vector` in the migrations; all four are offered on RDS PostgreSQL).
   The RDS major version must be the same as or newer than Cloud SQL's.
2. Export **data only** with `pg_dump --data-only --format=directory --jobs=N`, excluding `schema_migrations`,
   during the write freeze. Small and medium databases: `pg_dump` / `pg_restore`. A database too large for the
   window (threshold set in the rehearsal, Q5): AWS DMS full load + change data capture from Cloud SQL, cut
   over in the freeze.
3. **Row-level security.** Tables use `FORCE`, so a plain role reads zero rows and `pg_dump` refuses
   ("query would be affected by row-level security policy"); restoring with `COPY` into a table under RLS is
   refused too. The copy needs a migration role with `BYPASSRLS` on both sides (the managed superusers on
   Cloud SQL and RDS are not superusers; whether each lets us create such a role is checked in the rehearsal,
   Q4). Fallback if one side refuses: inside the freeze, the table owner switches `FORCE` off, copies and
   switches it on again, and a check proves `relforcerowsecurity` is back on for every table that had it.
   Never `DISABLE ROW LEVEL SECURITY`.
4. Load with `pg_restore --data-only --jobs=N` into the Encore-made schema, foreign keys deferred through
   `session_replication_role = replica` for the load session (if RDS refuses it for the migration role,
   load in the dump's table order). Sequences come with the data (`setval`).
5. **Verify every table:** exact `count(*)` by the `BYPASSRLS` role on both sides, plus a checksum of the
   rows in primary-key order (`md5(string_agg(t::text, '' ORDER BY pk))`, in chunks for big tables), with the
   same `TimeZone`, `DateStyle` and `extra_float_digits` on both sides. Any difference stops the cutover for
   that database. The existing restore check (`restore-check.script.mjs`) adds its catalogue counts and the
   `schema_migrations` read.
6. **Order:** platform first, so a failure stops early and the rest can wait: `identity`, `tenancy`, `iam`,
   `settings`, `config`, `audit`, `files`, `notifications`; then the academy, pay and comms databases;
   special-category last (`medical`, `safety`, `documents`), each verified before the next. There are no
   foreign keys across databases (one database per service), so the order is for control, not correctness.

**Encryption and signing keys stay the same.** Rows encrypted or hashed with `SettingsEnvelopeKey`,
`ProviderCredentialKey`, `CalendarTokenEncryptionKey`, `FootbarTokenEncryptionKey`,
`MetaAdsTokenEncryptionKey`, `OversightDeviceKeyEncryptionKey`, `ZatcaCredentialKey`, `PhoneHashKey`,
`PickupCodePepper`, `SsoSecretKeyring`, `WebhookSecretKeyring`, and tokens signed with `BetterAuthSecret`,
`OAuthSigningKey` / `OAuthSigningKeyPrevious` and the link signing keys, are readable on AWS only if `prod-aws`
gets **the same values**. Infisical is the source for both environments, so the sync copies them unchanged;
the smoke test (section 4) reads one row per key.

**Buckets.** `care-files`, `account-exports` and `brand-assets` are copied object for object into the buckets
Encore creates (their names come from the new environment's infra listing):

- `rclone copy` from GCS to S3 with `--checksum` (MD5; rclone keeps an MD5 for multipart uploads), run from a
  task inside the KS account in me-central-1, so the copy goes straight from Doha to the UAE and is stored
  nowhere else; then `rclone check --checksum` (`--download` for any object without a hash) and object counts
  and total bytes per prefix. Google's Storage Transfer Service is not usable while billing is closed.
- Keys, content types and cache headers are kept; signed URLs are made per request, so nothing in the
  database names a bucket. Absolute public URLs on `storage.googleapis.com` that were stored or sent (emails,
  cached site pages) are searched for after the load (Q8); the GCS copy stays readable for the 7 days of
  section 4.
- `account-exports` holds files that expire within days: copied anyway, then left to its purge cron.
- Vision buckets: nothing to copy (never applied, section 1.2).

**Redis and Pub/Sub are not copied.** Both caches are rebuilt (idempotency keys, rate limits, presence and
sequence logs). The strict cluster holds rate windows and worker nonces only; losing them during a freeze is
safe. Pub/Sub is drained before the freeze ends: every subscription's backlog must be zero on GCP before the
copy starts (at-least-once handlers, so a redelivery after the cutover is harmless; a lost message is not).

**Rollback.** Until production traffic writes to `prod-aws`, rollback is "point the domain back and lift the
freeze": GCP has not been written to. After the switch, writes on AWS would be lost by a rollback, so the
cutover has a decision point (section 4, step 9): no rollback after it without a reverse copy, which is
planned only if the owner asks for it. Cloud SQL backups and PITR (7 days) remain the source of truth for the
pre-cutover state while the GCP project is kept.

### 4. Cutover

1. **`staging-aws` first.** Create, connect, size, sync secrets, deploy the current `development` commit,
   load seed and synthetic data only (staging-gcp data is test data, so it is not migrated; Q6 asks whether
   any of it is needed). Smoke: `/health`, sign-in, one write per service area, a file upload and signed
   download, a Pub/Sub round trip (the pub/sub canary heartbeat), a cron tick (the Better Stack scheduler
   heartbeat), the maintenance switch, then **the T3 trace check** (ACA-2952: traces of the new environment
   carry no request or response body of a sensitive endpoint).
2. **Rehearse the data plan on `staging-aws`** with a copy of staging-gcp (if readable) or a synthetic
   dataset of production's shape: timings per database, the `BYPASSRLS` question, the checksum script, the
   bucket copy. The rehearsal's timings set the production window.
3. **Production, in a write-freeze window** announced in advance (status page, academies):
   - maintenance mode on for the console, Ops and Oversight hosts (the edge switch, ACA-2928); the API itself
     is not covered by that switch, so the freeze also stops writes at the API (Q9);
   - Pub/Sub backlogs at zero; crons paused or allowed to finish;
   - Postgres and buckets copied and verified (section 3);
   - `prod-aws` already deployed at the same commit before the window, through backend.yml with
     `PROD_ENCORE_ENV=prod-aws` (from then on production-gcp takes no further deploys), secrets synced,
     smoke-tested with no traffic.
4. **Switch.** Encore: move the custom domain `api.academorix.com` from `production-gcp` to `prod-aws`; the
   Cloudflare record stays a DNS-only CNAME to `custom-domain.encr.app` unless Encore gives a new target, in
   which case the record changes in Cloudflare (owner's DNS token). Web
   apps call `api.academorix.com` (`API_ORIGIN` in the console's `wrangler.jsonc`), so no frontend deploys.
5. Smoke on production (as step 1, read-mostly, a test academy for the writes), the T3 trace check, Better
   Stack heartbeats green, then maintenance off. The decision point: from here on, rollback loses writes.
6. **GCP stays read-only for 7 days** (no writes reach it once the domain has moved; nobody deletes
   anything). After 7 days, and **only on the owner's word**, the projects are deleted (Encore: delete the
   environments and approve the infrastructure deletion, which Encore never does by itself; then the
   projects).

### 5. Blockers and owner steps

| # | Blocker or step | Who | Notes |
| --- | --- | --- | --- |
| B1 | **GCP billing and data access.** Billing is closed (30 Nov 16:25Z); the API answers 503. No export, copy or Encore read works while the projects are suspended | owner (the CTO has put the data-loss question to him) | Re-enable billing at least for the migration window, or confirm there is nothing to keep. How long Google keeps data after billing closes must be read from Google's terms before any choice |
| B2 | **CloudFront verification**, AWS Support case 179495047400871 | owner, AWS Support | Encore creates a CloudFront distribution for `brand-assets`; without it the first deploy fails (it did on 18 Nov) |
| B3 | **me-central-1 quotas.** Standard on-demand EC2 is 8 vCPU; G and VT is 0 | owner asks AWS | Ask: Fargate on-demand vCPU for two environments with headroom (check its own quota; Encore runs on Fargate), standard EC2 to cover the migration runner and DMS, G and VT for the video GPU (section 6) |
| B4 | **Encore AWS environments.** Create `staging-aws` and `prod-aws` in Encore Cloud (Fargate, RDS), connect the KS account through the IAM role with Encore's external ID, region me-central-1, right-size (uae-environment-checklist.md steps 11, 11b, 12) | owner | The role is the only cross-account access; agents never run `aws` or `encore` against the account |
| B5 | **Secrets per environment.** 124 names; only the 17 with `type:production` follow a new production environment, the other 107 are bound to `production-gcp`'s id and must be set for `prod-aws`; staging the same for `staging-aws` | owner (values), the sync script | Infisical → Encore sync (infisical.md); values never typed by hand; the keys in section 3 must be identical |
| B6 | Encore confirms me-central-1 support and node types (Q1) | owner or CTO with Encore | |
| B7 | Privacy: the move from Doha to the UAE changes the stated storage location | owner, privacy lead | Privacy notice, DPIAs (video, venue recorder), records of processing; the UAE was always the stated target (`runway.yaml` line 17) |

### 6. Video GPU

- **Agents and development:** Modal (serverless GPU, per-second billing), with synthetic or openly licensed
  adult video only, never academy footage, as the staging rule of ADR 0073 already says.
- **Production:** on AWS in the KS account once the G and VT quota is granted (B3), in me-central-1 if a GPU
  instance type is offered there (to confirm in the quota request, Q2); otherwise the owner's EU / US
  processing exception of 27 Nov applies (processing only, blurred derived copy, nothing stored), on AWS in an
  EU region instead of europe-west4.
- **Until then:** the runner stays `fake` in production, as it is today on GCP (ADR 0073, Context). The CPU
  path moves from a Cloud Run job to an ECS task on Fargate in me-central-1, and the store from GCS to S3
  (code follow-up, section 9).

### 7. Costs (estimate)

Monthly, US$, on-demand list prices for me-central-1 **as read on 17 Nov 2026 with the AWS Price List API**
in [uae-environment-checklist.md](../runbooks/uae-environment-checklist.md) (section "Monthly cost, in
detail"), updated here only for today's counts (282 subscriptions instead of 261, 124 secrets instead of 86).
**An estimate**: usage rows are assumptions for pilot traffic; database and bucket sizes are unknown (Q5).
Pricing pages: [RDS](https://aws.amazon.com/rds/postgresql/pricing/),
[ElastiCache](https://aws.amazon.com/elasticache/pricing/), [Fargate](https://aws.amazon.com/fargate/pricing/),
[VPC / NAT](https://aws.amazon.com/vpc/pricing/), [ELB](https://aws.amazon.com/elasticloadbalancing/pricing/),
[SQS](https://aws.amazon.com/sqs/pricing/), [Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/),
[S3](https://aws.amazon.com/s3/pricing/), [CloudFront](https://aws.amazon.com/cloudfront/pricing/),
[DMS](https://aws.amazon.com/dms/pricing/), [EC2 G instances](https://aws.amazon.com/ec2/instance-types/g6/).

| Component (`prod-aws`) | Right-sized | Encore defaults |
| --- | --- | --- |
| RDS PostgreSQL: `db.t4g.medium` Single-AZ / default `db.m5.large` Multi-AZ, 10 GB | 56.88 | 319.60 |
| RDS Multi-AZ for the right-sized instance (recommended for real child data, Q10) | +about 57 | included |
| ElastiCache: 2 × `cache.t3.micro` / 4 × `cache.m7g.large` | 28.91 | 558.30 |
| Fargate, one task of 1 vCPU and 2 GB (a second task for availability: +46.87) | 46.87 | 46.87 |
| ALB, its capacity units and public IPv4 | 34.82 | 34.82 |
| NAT gateway and its data | 39.60 | 39.60 |
| SQS receives, 282 queues long-polling | about 16.30 | about 16.30 |
| Secrets Manager, 124 secrets | 49.60 | 49.60 |
| Logs, ECR, private DNS zone, CloudFront | 5.00 | 5.00 |
| S3, three buckets (size unknown; 50 GB assumed) | about 1.50 | about 1.50 |
| **`prod-aws`, per month** | **about 280** (about 385 with Multi-AZ and two tasks) | **about 1,070** |
| `staging-aws`, right-sized, the same shape | about 280 | |
| `infra/platform` stacks (checklist: ops tools running / paused) | about 330 / about 130 | |
| One-off migration: a DMS instance or an EC2 runner for a few days; GCS egress is billed by Google | tens of US$ (A) | |
| Video GPU on Modal (development) | per second of use; no fixed cost | |

### 8. Open questions

For the owner:

- **Q12** Keep or drop the GCP data: re-enable billing for the migration window? (B1)
- **Q10** Multi-AZ for `prod-aws`'s database from day 1 (about +US$57 a month), now that production holds real
  children's data?
- **Q6** Any staging-gcp data worth keeping, or start `staging-aws` from seed data only?
- **Q11** Delete figentra-ops on GCP, or move Chatwoot, Twenty and GlitchTip to the AWS stacks of
  `infra/platform` that already describe them (ADR 0044)? Was figentra-ops ever applied?

For the CTO (and Encore):

- **Q1** Encore: full support for me-central-1 (Fargate, RDS, ElastiCache node types, CloudFront), and how an
  environment's region and size are changed later.
- **Q2** Which GPU instance types (G4dn, G5, G6) are offered in me-central-1?
- **Q3** Where Encore stores traces and logs for an environment in our own AWS account.
- **Q4** `BYPASSRLS` migration role on Cloud SQL and on RDS (section 3, step 3).
- **Q5** Database and bucket sizes, which set the window length and DMS versus `pg_dump`.
- **Q7** Is there a BigQuery billing export or any other Google service outside the repository?
- **Q8** Are absolute `storage.googleapis.com` URLs stored anywhere (database columns, Sanity, sent emails)?
- **Q9** How the API is frozen for writes during the window (a read-only switch in the backend, or stopping
  the GCP service); the edge maintenance switch does not cover the API.

### 9. Follow-ups (not built by this ADR)

Code and docs the move needs, handed to the orchestrator for the Backlog:

- SafeSearch photo checks depend on Google's metadata server; on AWS they would fail closed and hold every
  community photo for a moderator. A provider on AWS (Amazon Rekognition, if offered in the region) or a
  Google key secret.
- The vision store (`gcs-video.function.ts`) and job client (`cloudrun-client.function.ts`) need S3 and ECS
  versions; `infra/gcp-vision` gets an AWS twin.
- The safeguarding backlog alert (`monitoring.tf`) becomes a CloudWatch alarm on the `safety-dsl-rota`
  queue's oldest-message age, routed to Better Stack.
- [backups-and-restore.md](../runbooks/backups-and-restore.md) rewritten for RDS (snapshots, PITR, the
  restore check).
- `runway.yaml`, `services/runway.yaml` and the `infra-gcp*` units updated, then retired with the projects.

## Consequences

- One provider for the backend, the scan, the ops tools and the video store; personal data in the UAE only.
- Production answers 503 today (billing closed) and comes back either on GCP (billing restored) or on AWS once
  B1 to B5 are done; the order is fixed by the blockers, not by engineering.
- Encore keeps owning the infrastructure, so the move is mostly configuration; the real work is the data copy
  and the four Google-bound code paths in section 9.
- Production costs about US$280 to 385 a month right-sized, plus staging and the platform stacks (section 7).
  Encore's default sizes would cost about US$1,070 for production alone, so right-sizing is part of B4.

## Revival trigger

Revisit if Encore cannot run in me-central-1 (Q1), if AWS refuses the quotas (B3), or if the owner restores
Google Cloud as the production home.
