# 0088 — Move from GCP to AWS (KS, me-central-1): every Encore environment and every self-managed piece leaves Google Cloud for the KS account in the UAE

- Status: Proposed. The owner decided the move on 1 Dec 2026 (~11:45Z, through the CTO: "we will migrate all
  things from Google to AWS"). This ADR plans it; nothing is created, copied or switched by it. It lands after
  the Window B merge. Revised the same day (~15:00Z) with the CTO's rulings: the T3 trace check defined
  (section 4.3), the tracking issue FIG-92, the secrets appendix (appendix A) and the cutover preconditions
  (section 4.1).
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
- Linear: FIG-88 (the decision log); **FIG-92** ("Encore AWS environments in KS (staging-aws,
  production-aws)", created 1 Dec 2026, a child of FIG-88, related to ACA-96) tracks the environments, the
  owner steps and the preconditions of section 4.1; ACA-96 ("6.1 Recreate staging and create production in
  the UAE account (KS)", Done on 30 Nov, although no `staging-aws` or `prod-aws` environment exists in Encore
  today, see section 1.1) is not reopened. The follow-ups in section 9 go to the orchestrator.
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
| Secrets | AWS Secrets Manager, injected at runtime | the **same names**; of the 124, 111 are needed as they are, 5 are not needed and 8 can be replaced by the service's IAM role ([appendix A](#appendix-a-secret-names-on-aws)); values from Infisical by the existing sync, set by the owner (section 5, B5) |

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
6; the SafeSearch photo check in the EU, precondition P3). What leaves me-central-1, as on GCP: CloudFront serves the public `brand-assets` bucket (academy logos)
from its global edge; Encore's own traces and logs are on Encore's platform (where is open question Q3, already
raised in uae-environment-checklist.md, rule 2).

**Encore's support for me-central-1.** Encore's pages do not list supported AWS regions; you pick the region
when you connect the account ([own cloud](https://encore.dev/docs/platform/deploy/own-cloud)). The deleted
`staging-aws` got as far as CloudFront in me-central-1, so the region works up to that step. Known limits:
me-central-1 is an opt-in region (the checklist checks `get-region-opt-status`, step 1); `cache.m6g.large`,
Encore's starting cache node, has **no ElastiCache price in me-central-1** (uae-environment-checklist.md,
section (b)), so the cache must be sized to a node type offered there; the connection needs an IAM role with
an external ID ("Require external ID", own-cloud page). Encore's AWS page says each Fargate task gets its own
role with access to "assigned AWS resources like S3 buckets and SQS queues"; it does not say whether we may add
our own permissions to those roles (appendix A, class c). Encore is asked to confirm full support and the role
question (Q1).

### 3. Data plan

**Principle: same commit, schema by Encore, data by us.** `prod-aws` is first deployed at **the exact commit
running on production-gcp** at the time of the window, with no data. Today that is `a69f0d87c1` (deployed
28 Nov 20:01Z, Encore `env_list`), which has none of the preconditions of section 4.1. The write freeze (P2)
must run on production-gcp to freeze it, so production-gcp is first deployed at a commit that carries P1 to
P4 (possible only once B1 brings the project back), and `prod-aws` at that same commit. Encore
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
  cached site pages) are found and rewritten or kept reachable before any GCP deletion (precondition P7); the
  GCS copy stays readable for the 7 days of section 4.
- `account-exports` holds files that expire within days: copied anyway, then left to its purge cron.
- Vision buckets: nothing to copy (never applied, section 1.2).

**Redis and Pub/Sub are not copied.** Both caches are rebuilt (idempotency keys, rate limits, presence and
sequence logs). The strict cluster holds rate windows and worker nonces only; losing them during a freeze is
safe. Pub/Sub is drained before the freeze ends: every subscription's backlog must be zero on GCP before the
copy starts (at-least-once handlers, so a redelivery after the cutover is harmless; a lost message is not).

**Writes allowed during the freeze.** The write freeze (precondition P2) still lets safeguarding and
emergency writes through, and every one of them is also appended to an encrypted write-ahead replay journal.
After the final copy, the journal is replayed into `prod-aws` (idempotent, keyed by id, counts and checksums
verified); the cutover is not complete until the journal shows 0 pending. Sign-ins stay possible during the
freeze, but the session rows they write are not copied: everyone signs in again after the cutover.

**Rollback.** Until production traffic writes to `prod-aws`, rollback is "point the domain back and lift the
freeze": GCP has not been written to. After the switch, writes on AWS would be lost by a rollback, so the
cutover has a decision point (section 4, step 9): no rollback after it without a reverse copy, which is
planned only if the owner asks for it. Cloud SQL backups and PITR (7 days) remain the source of truth for the
pre-cutover state while the GCP project is kept.

### 4. Cutover

#### 4.1 Preconditions

The cutover (step 1 of section 4.2 for `staging-aws` excepted) cannot start until every line below is done.
Each line names who builds or decides it and the issue that tracks it. FIG-92 lists them as its cutover
preconditions.

| # | Precondition | Done when | Who | Issue |
| --- | --- | --- | --- | --- |
| P1 | **A cloud-independent safeguarding backlog alert.** Today the alert is a Cloud Monitoring policy on the `safety-dsl-rota` subscription's oldest unacknowledged age (`infra/gcp-app/monitoring.tf` lines 22 to 31), and it went down with GCP. Its replacement is app-level: an Encore cron in the safety service measures the oldest waiting DSL-rota item, alerts Better Stack and notifies the DSL rota through the existing safeguarding path, with neutral text and no child or case detail; a healthy run pings a heartbeat, so a dead cron or a failed measurement alerts too | landed on `development`, running on production-gcp and on `staging-aws`, and a test alert seen in Better Stack from `staging-aws` | agent lane `fix/safeguarding-backlog-alert-2026-12-01` (CTO-promoted 1 Dec, HIGH); lands through Lukas; the threshold matches the GCP policy's `dsl_rota_backlog_threshold_seconds` | the safeguarding issue that lane names; FIG-92 |
| P2 | **The API write-freeze switch.** A flag-guarded read-only mode: writes answer `503` with `Retry-After`, reads are served, health endpoints work. Webhooks answer `503` too (providers retry onto AWS after the cutover). Safeguarding and emergency writes are never refused, and each is also appended to an encrypted write-ahead replay journal that is replayed into `prod-aws` after the final copy (section 3). Sign-in stays open; its session rows are dropped. Crons pause during the freeze except the safety crons, whose writes are journaled. Only the platform operator can switch it, and each switch is audited. The edge maintenance switch (ACA-2928) still covers the console, Ops and Oversight hosts | landed with its replay tool, deployed to production-gcp with the flag OFF, switched on and off once on `staging-aws` | agent lane `feat/api-write-freeze-2026-12-01` (HIGH; ships with its flag off in production; lands after Window B with the migration) | FIG-88, ACA-96; FIG-92 |
| P3 | **SafeSearch on AWS: decided, Amazon Rekognition `DetectModerationLabels` in eu-west-1 (Ireland).** Rekognition is **not offered in me-central-1** (nor in me-south-1). AWS's [Rekognition endpoints page](https://docs.aws.amazon.com/general/latest/gr/rekognition.html), read 1 Dec 2026, lists no Middle East region except il-central-1 (moderation only). eu-west-1 is chosen because today's check already runs in the EU (Google Vision's EU endpoint, `safesearch.ts` lines 13 to 22, disclosed as EU processing), and eu-west-1 has the highest default rate (50 transactions per second). **What crosses:** the photo's bytes only, in the request body. No name, user id, academy id, caption or file key goes with it, and only the moderation labels come back. A community photo can show identifiable people, children among them, so the image is personal data. The data stays in the EU, with a new processor: AWS replaces Google. The KS account's AWS Organizations AI services opt-out policy must cover Rekognition, so that images are not kept to improve the service. **Consent and DPIA:** no new consent, because EU processing of the photo check is already disclosed. The DPIA and the sub-processor list change from Google Vision (EU) to AWS Rekognition (eu-west-1). The hold policy (LIKELY or VERY_LIKELY adult, violence or racy content holds) maps to Rekognition's top-level categories and a confidence threshold, set in the rehearsal. **No fail-closed photo hold at cutover:** the provider must be live and verified on `staging-aws` before the window, or every community photo would wait for a moderator. Credentials: the service's role if Encore allows it (Q1), else a new secret pair through the normal secret process | the provider is built and selected for the AWS environments, a clean photo and a held test image are checked on `staging-aws`, the DPIA line and the sub-processor list are updated, the opt-out policy is set | an agent lane builds it; the owner and the privacy lead sign off the DPIA and the sub-processor change (Q13) | FIG-92 |
| P4 | **The vision store and jobs move.** The video store moves from GCS (`gcs-video.function.ts`) to an S3 bucket in me-central-1, and the CPU job runner moves from the Cloud Run Admin API client (`cloudrun-client.function.ts`) to an ECS task on Fargate in me-central-1. The GPU runs on Modal until the AWS G and VT quota is granted (section 6); production's runner stays `fake` until then | S3 store and ECS runner landed, a synthetic clip analysed end to end on `staging-aws` | agent lane (to be started); the owner raises the quota (B3) | FIG-92 |
| P5 | **A backups-and-restore runbook for RDS.** [backups-and-restore.md](../runbooks/backups-and-restore.md) covers Cloud SQL only. The RDS version covers automated backups and PITR retention (7 days or more, as on Cloud SQL), manual snapshots before the window, a restore into a NEW instance, and a restore drill on `staging-aws` with the restore check (`restore-check.script.mjs`) | runbook landed, one restore drill on `staging-aws` recorded with its timings | agent lane (docs) writes it; the owner runs the drill commands | FIG-92 |
| P6 | **Rename the `video-batch-poll` cron title**, because the AWS Batch stack was retired on 27 Nov. It is **already done in code**: commit `d9bcf93051` (28 Nov) titles it "Video analysis: reconcile remote jobs (timeouts, lost callbacks, leftover outputs)" (`services/vision/video-analysis/src/infra/cron.ts` line 24, the Ops cron catalogue line 901). Production-gcp still runs `a69f0d87c1`, which has the old "reconcile AWS Batch jobs" title | the AWS environments run a commit that contains `d9bcf93051` (true of any commit carrying P1 and P2) | none left to build; checked in the `prod-aws` cron listing | FIG-92 |
| P7 | **A scan for stored `storage.googleapis.com` URLs before ANY GCP deletion.** The known source is public `brand-assets` URLs (`brand-assets.function.ts` lines 41 and 42: academy logos and site share images), which can sit in database columns, Sanity documents, cached site pages and sent emails. The scan is read-only: every text and JSON column of every database, read through the `BYPASSRLS` role, plus the Sanity datasets. **Plan:** stored URLs are rewritten in the freeze, after the copy, from the GCS prefix to the new public URL of the S3 bucket behind CloudFront, column by column, with a count of 0 left as the check. Sent emails cannot be rewritten, so the GCS `brand-assets` bucket stays publicly readable until the owner decides (Q14), and its deletion waits for that answer | scan result recorded (counts per column, no values), rewrite rehearsed on `staging-aws` | agent lane (script, read-only on production); the owner decides how long the old public bucket stays | FIG-92 |

#### 4.2 Steps

1. **`staging-aws` first.** Create, connect, size, sync secrets, deploy the current `development` commit,
   load seed and synthetic data only (staging-gcp data is test data, so it is not migrated; Q6 asks whether
   any of it is needed). Smoke: `/health`, sign-in, one write per service area, a file upload and signed
   download, a Pub/Sub round trip (the pub/sub canary heartbeat), a cron tick (the Better Stack scheduler
   heartbeat), the maintenance switch, the write freeze on and off (P2), a SafeSearch check (P3), then
   **the T3 trace check** (section 4.3).
2. **Rehearse the data plan on `staging-aws`** with a copy of staging-gcp (if readable) or a synthetic
   dataset of production's shape: timings per database, the `BYPASSRLS` question, the checksum script, the
   bucket copy, the journal replay (P2), the URL rewrite (P7). The rehearsal's timings set the production
   window.
3. **Production, in a write-freeze window** announced in advance (status page, academies), once P1 to P7
   are done:
   - maintenance mode on for the console, Ops and Oversight hosts (the edge switch, ACA-2928), and the API
     write freeze on for production-gcp (P2); the status page says that everyone signs in again afterwards;
   - Pub/Sub backlogs at zero; crons paused except the safety crons (P2);
   - Postgres and buckets copied and verified (section 3), stored URLs rewritten (P7), then the replay
     journal replayed into `prod-aws` until it shows 0 pending;
   - `prod-aws` already deployed at the same commit before the window, through backend.yml with
     `PROD_ENCORE_ENV=prod-aws` (from then on production-gcp takes no further deploys), secrets synced,
     smoke-tested with no traffic, T3 passed.
4. **Switch.** Encore: move the custom domain `api.academorix.com` from `production-gcp` to `prod-aws`; the
   Cloudflare record stays a DNS-only CNAME to `custom-domain.encr.app` unless Encore gives a new target, in
   which case the record changes in Cloudflare (owner's DNS token). Web
   apps call `api.academorix.com` (`API_ORIGIN` in the console's `wrangler.jsonc`), so no frontend deploys.
5. Smoke on production (as step 1, read-mostly, a test academy for the writes), the T3 trace check, Better
   Stack heartbeats green (the safeguarding backlog heartbeat of P1 included), then maintenance off. The
   decision point: from here on, rollback loses writes.
6. **GCP stays read-only for 7 days** (no writes reach it once the domain has moved; nobody deletes
   anything). After 7 days, and **only on the owner's word** and after P7's answer, the projects are deleted
   (Encore: delete the environments and approve the infrastructure deletion, which Encore never does by
   itself; then the projects).

#### 4.3 The T3 trace check

T3 proves that the new environment's traces keep no secret or personal value from a request. It runs on
`staging-aws` (step 1), on `prod-aws` before any traffic (step 3) and on production after the switch
(step 5). It has two parts, and both must pass. It reads traces through the Encore Cloud API (the trace list
and the trace details of the environment) with a read-only Encore Cloud key that the person running it holds.
No trace content is copied anywhere; only the counts below are recorded.

- **(a) Planted values never appear.** A fresh random marker per run (`t3-` and 32 hex characters; not
  personal data) is planted in three places on every probe request to the deployed environment:
  - a dummy header `X-T3-Probe: <marker>`;
  - a dummy cookie `t3_probe=<marker>`, next to the real session cookie;
  - a dummy query value `?t3_probe=<marker>`.

  The probe requests are a public endpoint, an authenticated read and an authenticated write of the test
  academy, and one `sensitive` endpoint. After the traces are ingested (wait up to 5 minutes), every trace of
  the environment in the probe window is listed and every span's details are read. The marker, its
  URL-encoded form and its base64 form are searched for. **Pass:** 0 hits, and the probe requests' own traces
  were found. If no probe trace is found, the result is "inconclusive", which is not a pass.
- **(b) No body of a `sensitive` endpoint in any trace.** The list of `sensitive` endpoints comes from the
  deployed commit's app metadata (on the Window B tip, `sensitive: true` appears 304 times in 165 service source files, tests excluded). The static gate
  `check-sensitive-credential-fields.mjs` must report 0 at that commit. The smoke calls the reachable
  `sensitive` endpoints with test data, with a second marker in a string field. Then every span in the window
  whose endpoint is `sensitive` is checked: its request and response payloads must be absent or redacted, and
  the second marker must not appear in any span of any trace. **Pass:** 0 `sensitive` spans with a payload,
  and 0 marker hits.

Recorded per run: environment, commit, time window, traces read, spans read, hits for (a) and (b). Any hit
stops the cutover at that step. T3 belongs with ACA-2952 (traces of a deployed environment carry no request
or response body of a sensitive endpoint).

### 5. Blockers and owner steps

| # | Blocker or step | Who | Notes |
| --- | --- | --- | --- |
| B1 | **GCP billing and data access.** Billing is closed (30 Nov 16:25Z); the API answers 503. No export, copy or Encore read works while the projects are suspended | owner (the CTO has put the data-loss question to him) | Re-enable billing at least for the migration window, or confirm there is nothing to keep. How long Google keeps data after billing closes must be read from Google's terms before any choice |
| B2 | **CloudFront verification**, AWS Support case 179495047400871 | owner, AWS Support | Encore creates a CloudFront distribution for `brand-assets`; without it the first deploy fails (it did on 18 Nov) |
| B3 | **me-central-1 quotas.** Standard on-demand EC2 is 8 vCPU; G and VT is 0 | owner asks AWS | Ask: Fargate on-demand vCPU for two environments with headroom (check its own quota; Encore runs on Fargate), standard EC2 to cover the migration runner and DMS, G and VT for the video GPU (section 6) |
| B4 | **Encore AWS environments.** Create `staging-aws` and `prod-aws` in Encore Cloud (Fargate, RDS), connect the KS account through the IAM role with Encore's external ID, region me-central-1, right-size (uae-environment-checklist.md steps 11, 11b, 12) | owner | The role is the only cross-account access; agents never run `aws` or `encore` against the account |
| B5 | **Secrets per environment.** 124 names ([appendix A](#appendix-a-secret-names-on-aws)): 5 are not needed; 14 needed ones carry `type:production` and follow a new production environment by themselves; the other 105 needed ones are bound to `production-gcp`'s id and must be set for `prod-aws` (97 if the 8 AWS key secrets of class c are replaced by roles); staging the same for `staging-aws` | owner (values), the sync script | Infisical → Encore sync (infisical.md); values never typed by hand; the keys in section 3 must be identical |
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
  (precondition P4).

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
- **Q13** (with the privacy lead) Approve Amazon Rekognition in eu-west-1 as the SafeSearch processor in
  place of Google Vision's EU endpoint, and the matching DPIA and sub-processor changes (P3).
- **Q14** How long the old public `brand-assets` bucket on GCS stays readable for links in emails already
  sent (P7).

For the CTO (and Encore):

- **Q1** Encore: full support for me-central-1 (Fargate, RDS, ElastiCache node types, CloudFront), how an
  environment's region and size are changed later, and whether we may add permissions (Textract, SES, S3
  outside Encore, Rekognition) to the task roles Encore creates (appendix A, class c; P3).
- **Q2** Which GPU instance types (G4dn, G5, G6) are offered in me-central-1?
- **Q3** Where Encore stores traces and logs for an environment in our own AWS account.
- **Q4** `BYPASSRLS` migration role on Cloud SQL and on RDS (section 3, step 3).
- **Q5** Database and bucket sizes, which set the window length and DMS versus `pg_dump`.
- **Q7** Is there a BigQuery billing export or any other Google service outside the repository?
- Q8 (stored `storage.googleapis.com` URLs) and Q9 (the API write freeze) are answered by preconditions P7
  and P2.

### 9. Follow-ups (not built by this ADR)

The code and docs the cutover depends on are now the preconditions P1 to P7 (section 4.1), tracked by FIG-92.
Left for the orchestrator's Backlog:

- `runway.yaml`, `services/runway.yaml` and the `infra-gcp*` units updated, then retired with the projects;
  `infra/gcp-vision` gets an AWS twin with P4.
- The T3 trace check (section 4.3) has no script yet; until one exists it is run by hand from section 4.3.

## Consequences

- One provider for the backend, the scan, the ops tools and the video store; personal data stored in the UAE
  only (processing outside it stays as disclosed: the AI routes, the GPU, the SafeSearch check in the EU).
- Production answers 503 today (billing closed) and comes back either on GCP (billing restored) or on AWS once
  B1 to B5 and P1 to P7 are done; the order is fixed by the blockers, not by engineering.
- Encore keeps owning the infrastructure, so the move is mostly configuration; the real work is the data copy
  and the preconditions of section 4.1 (the safeguarding alert, the write freeze, SafeSearch, the vision
  store and jobs).
- The owner's secret step shrinks to 105 names for `prod-aws` (97 if Encore allows the task roles), out of
  124 (appendix A).
- Production costs about US$280 to 385 a month right-sized, plus staging and the platform stacks (section 7).
  Encore's default sizes would cost about US$1,070 for production alone, so right-sizing is part of B4.

## Revival trigger

Revisit if Encore cannot run in me-central-1 (Q1), if AWS refuses the quotas (B3), or if the owner restores
Google Cloud as the production home.

## Appendix A. Secret names on AWS

The 124 secret **names** of `production-gcp`, from Encore Cloud's read-only secret listing on 1 Dec 2026 (names,
selectors and dates only; no value was read or is written here). Each name is checked against the
`secret("…")` declarations under `services/` on the Window B tip. "Bound to" is the Encore selector: a
`type:production` secret follows any production environment, so `prod-aws` gets it without a step; a secret
bound to the production-gcp environment id must be set again for `prod-aws`.

Classes:

- **(a) needed on AWS as it is:** the same name, the same value from Infisical.
- **(b) not needed after the move.** None of the 124 is GCP-specific: every Google Cloud access (Cloud
  Vision, the GCS video store, the Cloud Run job client, the deploy) is keyless, through the metadata server
  or Workload Identity, so no Encore secret exists for it. The names in (b) are the ones no code declares on
  the tip any more; they are not set on AWS and go with the GCP project.
- **(c) replaced by an AWS equivalent:** static AWS key pairs that the backend uses today from outside AWS.
  Inside the KS account, the service's own task role can replace them, **if** Encore lets us grant those
  roles the extra permissions (Q1). Until Encore confirms it, they are set like class (a).

**Counts: (a) 111, (b) 5, (c) 8; 124 in all.** The owner's step for `prod-aws`: 14 needed names follow by
their `type:production` selector; 105 must be set (the sync does it from Infisical), or 97 if class (c) is
replaced by roles.

### A.1 Class (a): needed on AWS as it is (111)

| # | Name | Bound to | Note |
| --- | --- | --- | --- |
| 1 | `AnthropicApiKey` | production-gcp id |  |
| 2 | `AppStoreConnectApiKey` | production-gcp id |  |
| 3 | `AppleClientSecret` | production-gcp id |  |
| 4 | `AppleMessagesWebhookSecret` | `type:production` |  |
| 5 | `AppleSignInKeyId` | production-gcp id |  |
| 6 | `AppleSignInPrivateKey` | production-gcp id |  |
| 7 | `AppleTeamId` | production-gcp id |  |
| 8 | `AppleWalletCertificate` | production-gcp id |  |
| 9 | `AppleWalletPassTypeId` | production-gcp id |  |
| 10 | `AppleWalletPrivateKey` | production-gcp id |  |
| 11 | `AppleWalletTeamId` | production-gcp id |  |
| 12 | `AppleWalletWwdrCertificate` | production-gcp id |  |
| 13 | `AssistantApprovalLinkKey` | `type:production` | **same value** as production-gcp (section 3) |
| 14 | `BedrockApiKey` | production-gcp id | Bedrock in eu-north-1, outside the KS region: stays a key |
| 15 | `BetterAuthApiKey` | production-gcp id |  |
| 16 | `BetterAuthSecret` | production-gcp id | **same value** as production-gcp (section 3) |
| 17 | `BetterStackHeartbeatAccountErase` | `type:production` | the same heartbeat; only one environment runs the job at a time |
| 18 | `BetterStackHeartbeatCommerceRelay` | `type:production` | the same heartbeat; only one environment runs the job at a time |
| 19 | `BetterStackHeartbeatEmergency` | production-gcp id | the same heartbeat; only one environment runs the job at a time |
| 20 | `BetterStackHeartbeatLatePickups` | `type:production` | the same heartbeat; only one environment runs the job at a time |
| 21 | `BetterStackHeartbeatMedicalFlags` | `type:production` | the same heartbeat; only one environment runs the job at a time |
| 22 | `BetterStackHeartbeatMessagingRetention` | `type:production` | the same heartbeat; only one environment runs the job at a time |
| 23 | `BetterStackHeartbeatNotifications` | production-gcp id | the same heartbeat; only one environment runs the job at a time |
| 24 | `BetterStackHeartbeatPubsubCanary` | `type:production` | the same heartbeat; only one environment runs the job at a time |
| 25 | `BetterStackHeartbeatReconcile` | `type:production` | the same heartbeat; only one environment runs the job at a time |
| 26 | `BetterStackHeartbeatScheduler` | production-gcp id | the same heartbeat; only one environment runs the job at a time |
| 27 | `CalendarTokenEncryptionKey` | production-gcp id | **same value** as production-gcp (section 3) |
| 28 | `CloudflareApiToken` | production-gcp id |  |
| 29 | `CloudflareStream` | production-gcp id |  |
| 30 | `CloudflareWorkersReadToken` | production-gcp id |  |
| 31 | `ContextDevApiKey` | production-gcp id |  |
| 32 | `DemoAccountPassword` | production-gcp id |  |
| 33 | `DeployGuardToken` | production-gcp id |  |
| 34 | `DiditApiKey` | production-gcp id |  |
| 35 | `DiditKybWorkflowId` | production-gcp id |  |
| 36 | `DiditKycWorkflowId` | production-gcp id |  |
| 37 | `DiditWebhookSecret` | production-gcp id |  |
| 38 | `EdgeWorkerSharedSecret` | production-gcp id |  |
| 39 | `EsriApiKey` | production-gcp id |  |
| 40 | `ExpoAccessToken` | production-gcp id |  |
| 41 | `FootbarClientSecret` | production-gcp id |  |
| 42 | `FootbarTokenEncryptionKey` | production-gcp id | **same value** as production-gcp (section 3) |
| 43 | `FootbarWebhookPathToken` | production-gcp id |  |
| 44 | `Ga4MeasurementProtocolSecret` | production-gcp id | GA4, not Google Cloud hosting |
| 45 | `GoogleAdsDeveloperToken` | production-gcp id | Google Ads API |
| 46 | `GoogleAdsOAuthClientSecret` | production-gcp id | Google Ads API |
| 47 | `GoogleAdsRefreshToken` | production-gcp id | Google Ads API |
| 48 | `GoogleCalendarClientSecret` | production-gcp id | Google Calendar API, not Google Cloud hosting |
| 49 | `GoogleClientSecret` | production-gcp id | Google sign-in, not Google Cloud hosting |
| 50 | `GoogleWalletIssuerId` | production-gcp id | Google Wallet API, not Google Cloud hosting |
| 51 | `GoogleWalletPrivateKey` | production-gcp id | Google Wallet API, not Google Cloud hosting |
| 52 | `GoogleWalletServiceAccountEmail` | production-gcp id | Google Wallet API, not Google Cloud hosting |
| 53 | `InspectionHandshakeSecret` | production-gcp id |  |
| 54 | `LeadUnsubscribeSigningKey` | production-gcp id | **same value** as production-gcp (section 3) |
| 55 | `MetaAdsAppSecret` | production-gcp id |  |
| 56 | `MetaAdsTokenEncryptionKey` | production-gcp id | **same value** as production-gcp (section 3) |
| 57 | `MetaConversionsApiToken` | production-gcp id |  |
| 58 | `MicrosoftCalendarClientSecret` | production-gcp id |  |
| 59 | `MicrosoftClientSecret` | production-gcp id |  |
| 60 | `OAuthSigningKey` | `type:production` | **same value** as production-gcp (section 3) |
| 61 | `OAuthSigningKeyPrevious` | `type:production` | **same value** as production-gcp (section 3) |
| 62 | `OpsBootstrapOperators` | production-gcp id |  |
| 63 | `OpsClaimSecret` | production-gcp id |  |
| 64 | `OversightDeviceKeyEncryptionKey` | production-gcp id | **same value** as production-gcp (section 3) |
| 65 | `PhoneHashKey` | production-gcp id | **same value** as production-gcp (section 3) |
| 66 | `PickupCodePepper` | production-gcp id | **same value** as production-gcp (section 3) |
| 67 | `PlayServiceAccountKey` | production-gcp id | Google Play, not Google Cloud hosting |
| 68 | `ProviderCredentialKey` | production-gcp id | **same value** as production-gcp (section 3) |
| 69 | `RecordQrSigningKey` | production-gcp id | **same value** as production-gcp (section 3) |
| 70 | `ResendApiKey` | production-gcp id |  |
| 71 | `ResendWebhookSecret` | production-gcp id |  |
| 72 | `SanityOpsToken` | production-gcp id |  |
| 73 | `SeedKey` | production-gcp id |  |
| 74 | `SettingsEnvelopeKey` | production-gcp id | **same value** as production-gcp (section 3) |
| 75 | `ShortLinkSigningKey` | production-gcp id | **same value** as production-gcp (section 3) |
| 76 | `SitesFormSigningKey` | production-gcp id | **same value** as production-gcp (section 3) |
| 77 | `SitesFormsToken` | production-gcp id |  |
| 78 | `SitesRevalidateToken` | production-gcp id |  |
| 79 | `SlackOpsWebhook` | production-gcp id |  |
| 80 | `SsoSecretKeyring` | production-gcp id | **same value** as production-gcp (section 3) |
| 81 | `StripeBillingWebhookSecret` | production-gcp id |  |
| 82 | `StripeConnectClientId` | production-gcp id |  |
| 83 | `StripeConnectWebhookSecret` | production-gcp id |  |
| 84 | `StripeSecretKey` | production-gcp id |  |
| 85 | `StripeTestConnectWebhookSecret` | production-gcp id | as on GCP |
| 86 | `StripeTestSecretKey` | production-gcp id | test-mode key kept beside the live one, as on GCP |
| 87 | `StripeTestWebhookSecret` | production-gcp id | as on GCP |
| 88 | `StripeWebhookSecret` | production-gcp id |  |
| 89 | `TelegramAssistantBotToken` | `type:production` |  |
| 90 | `TelegramAssistantWebhookSecret` | `type:production` |  |
| 91 | `TurnstileSecretKey` | production-gcp id |  |
| 92 | `TurnstileSiteKey` | production-gcp id |  |
| 93 | `TwentyApiKey` | production-gcp id |  |
| 94 | `TwentyBaseUrl` | production-gcp id | the value changes only if Twenty moves (Q11) |
| 95 | `TwilioAccountSid` | production-gcp id |  |
| 96 | `TwilioApiKeySecret` | production-gcp id |  |
| 97 | `TwilioApiKeySid` | production-gcp id |  |
| 98 | `TwilioAuthToken` | production-gcp id |  |
| 99 | `TwilioVerifyServiceSid` | production-gcp id |  |
| 100 | `UaePassClientId` | production-gcp id |  |
| 101 | `UaePassClientSecret` | production-gcp id |  |
| 102 | `UnifonicAppSid` | production-gcp id |  |
| 103 | `UnifonicWebhookSecret` | production-gcp id |  |
| 104 | `VideoWorkerCallbackSecret` | production-gcp id |  |
| 105 | `WebPushVapidPrivateKey` | production-gcp id |  |
| 106 | `WebhookSecretKeyring` | production-gcp id | **same value** as production-gcp (section 3) |
| 107 | `WhatsAppAccessToken` | production-gcp id |  |
| 108 | `WhatsAppAppSecret` | production-gcp id |  |
| 109 | `WhatsAppAssistantAccessToken` | `type:production` |  |
| 110 | `WhatsAppWebhookVerifyToken` | production-gcp id |  |
| 111 | `ZatcaCredentialKey` | production-gcp id | **same value** as production-gcp (section 3) |

### A.2 Class (b): not needed after the move (5)

| # | Name | Bound to | Note |
| --- | --- | --- | --- |
| 1 | `BetterStackHeartbeatErasure` | `type:production` | no `secret()` declares it on the Window B tip |
| 2 | `BetterStackHeartbeatOutbox` | `type:production` | no `secret()` declares it on the Window B tip |
| 3 | `BetterStackHeartbeatPaymentsWebhook` | `type:production` | no `secret()` declares it on the Window B tip |
| 4 | `ChatwootIdentityValidationToken` | production-gcp id | no `secret()` declares it on the Window B tip (only a structure codemod mentions it) |
| 5 | `IntercomIdentitySecret` | production-gcp id | no `secret()` declares it on the Window B tip |

### A.3 Class (c): replaced by an AWS equivalent (8)

| # | Name | Bound to | Note |
| --- | --- | --- | --- |
| 1 | `OcrAwsAccessKeyId` | production-gcp id | Textract key pair (`services/platform/ocr/src/infra/secrets.ts`) → the `ocr` service's task role |
| 2 | `OcrAwsSecretAccessKey` | production-gcp id | as above |
| 3 | `ScanAwsAccessKeyId` | production-gcp id | GuardDuty scan-staging copy (`scan.action.ts`; used on AWS, not on GCP, where ClamAV scans) → the `files` service's task role, scan-staging bucket in me-central-1 |
| 4 | `ScanAwsSecretAccessKey` | production-gcp id | as above |
| 5 | `SesAccessKeyId` | production-gcp id | SES key pair (`services/platform/notifications/src/infra/secrets.ts`) → the `notifications` service's task role |
| 6 | `SesSecretAccessKey` | production-gcp id | as above |
| 7 | `VideoBucketAwsAccessKeyId` | production-gcp id | S3 video bucket key pair (`video-bucket.service.ts`) → the `files` service's task role (P4) |
| 8 | `VideoBucketAwsSecretAccessKey` | production-gcp id | as above |
