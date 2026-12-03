# 0088 — Move from GCP to AWS (KS, me-central-1): AWS me-central-1 only; GCP retired, no rolls (owner 1 Dec); empty start (owner 2 Dec)

- Status: **AWS me-central-1 only; GCP retired, no rolls (owner 1 Dec); empty start (owner 2 Dec).** Dated
  amendment of 2 Dec 2026 (CTO, ACA-3078, FIG-88); see "Amendment (2 Dec 2026)" below. Sections 3 and 4 are
  rewritten for the empty start; the rest of the ADR stands as written on 1 Dec, read with the amendment.
  Title until 2 Dec: "Move from GCP to AWS (KS, me-central-1), with GCP Doha kept ready: AWS in the UAE is the
  target, Google Cloud in Doha stays ready, and one residency profile per environment switches between them".
- Earlier status (revision a3, 1 Dec 2026): Proposed. The owner decided the move on 1 Dec 2026 (~11:45Z, through the CTO: "we will migrate all
  things from Google to AWS"). This ADR plans it; nothing is created, copied or switched by it. It lands after
  the Window B merge. Revised the same day (~15:00Z) with the CTO's rulings: the T3 trace check defined
  (section 4.3), the tracking issue FIG-92, the secrets appendix (appendix A) and the cutover preconditions
  (section 4.1). Revised again (revision a3) with the CTO's rulings of ~15:40Z on the FIG-92 r0 residency
  inventory: AWS in the UAE (me-central-1) is the **target**, Google Cloud in Doha (me-central1) is kept
  **ready**, and a **dual-cloud switch** through one residency profile per environment (FIG-92 r1) moves an
  environment from one to the other in either direction (section 0); the rulings are recorded in section 0.1.
  This revision is docs-only and lands before FIG-92 r1.
  Revision b1 (ACA-3073, 2 Dec): the production environment on AWS is named `production-aws` everywhere
  (earlier text here used a shorter name; CI and the service kit already used `production-aws`), and
  `production-gcp` / `staging-gcp` are no longer deploy, guard or seed options (owner, 1 Dec: no GCP rolls,
  even if billing reopens). They stay named in this ADR only as the source of the data move. The `.github`
  part (backend.yml, frontends.yml, seed-staging.yml) goes through a gate-file train.
- Date: 2026-12-01
- Deciders: the owner (the decision; on 1 Dec ~15:30Z: keep both clouds available and switch to whichever is
  settled); Idris (CTO, the briefs, the rulings of section 0.1 and the data-loss question to the owner); drafted
  by Claude
- Supersedes (once accepted): the "interim home" status of Google Cloud in `runway.yaml` (accounts `gcp-prod`,
  `gcp-staging`, `figentra-ops`) and `services/runway.yaml` (production-gcp, staging-gcp), which becomes "kept
  ready" (section 0); the fixed storage region of [ADR 0073](0073-video-analysis-cpu-doha.md) (the store follows
  the environment's residency profile: Doha on the GCP profile, the UAE on the AWS profile). It does not change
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
  the UAE account (KS)", Done on 30 Nov, although no `staging-aws` or `production-aws` environment exists in Encore
  today, see section 1.1) is not reopened. FIG-92 also carries the residency work: r0, the read-only
  inventory of every residency and cloud fact (done 1 Dec, findings F1 to F7), and r1, the residency profile,
  the cloud adapters, the pending UAE legal set and the residency-switch runbook (to be built after this
  revision lands). The follow-ups in section 9 go to the orchestrator.
- Runbooks: [gcp-to-aws-cutover.md](../runbooks/gcp-to-aws-cutover.md) (steps only; the first switch, GCP Doha
  to AWS UAE); `residency-switch.md` in the same folder, both directions (GCP Doha to AWS UAE and back), is
  written by FIG-92 r1 and does not exist yet.

## Amendment (2 Dec 2026): AWS only, Google Cloud retired, an empty start

Two owner decisions, relayed by the CTO, change this ADR. They are added here as a dated amendment; the
text of revision a3 is kept, except sections 3 and 4, which are rewritten (each says so).

- **AWS me-central-1 only; Google Cloud retired, no rolls** (owner, 1 Dec 2026 ~11:45Z, "we will migrate all
  things from Google to AWS"). Nothing is deployed to `staging-gcp` or `production-gcp` again, even if Google
  Cloud billing reopens; the only exception is a step the owner decides himself. Google Cloud is **not kept
  ready**: section 0's "kept ready", the warm-or-cold question (Q15) and the switch back from AWS to Google
  Cloud no longer apply. The residency profile (P10) still states where data is stored; no environment uses
  the GCP profile any more.
- **An empty start** (owner, 2 Dec 2026 ~11:10Z, export option A). There are no real academies on
  production, so `production-aws` starts empty: no data is carried from Google Cloud into production. The
  copy, its checksums, the write freeze and the replay journal are dropped (section 3), and so are the
  restore and verify steps of the cutover (section 4).
- **The release gate** (owner, 2 Dec 2026 ~10:45Z). `production-aws` is deployed only at a candidate commit
  that passed the release gate on `staging-aws` (new precondition P12, section 4.1).

Effects on the other sections, read with them:

| Section | Effect |
| --- | --- |
| 0 | Google Cloud in Doha is retired, not kept ready. The residency-switch runbook needs no AWS-to-GCP direction |
| 1 | The Google Cloud inventory is now the list of leftovers. They are deleted only on the owner's word, never by an agent: the Cloud SQL backup `1796202091452`, the `account-exports` bucket binding, the Doha copies (instances, buckets, backups), the Encore GCP environments and the KMS and Workload Identity items of section 1.3. The list is in [gcp-to-aws-cutover.md](../runbooks/gcp-to-aws-cutover.md) |
| 2 | Unchanged. The production environment is named `production-aws` (backend.yml, [uae-environment-checklist.md](../runbooks/uae-environment-checklist.md)); where this ADR says `prod-aws`, it means `production-aws` |
| 5 | B1 is closed: nothing is kept (Q12 answered, option A). B5: no rows are carried over, so the keys of section 3 need not have the same values as `production-gcp`; the owner decides. The physical AWS names (the scan bucket `academorix-scan-prod-aws`, the IAM user `academorix-files-scanner-prod-aws`) stay as they are |
| 7 | The one-off migration row (DMS or an EC2 runner, GCS egress) drops |
| 8 | Answered: Q12 (drop the GCP data), Q6 (`staging-aws` starts from seed data only), Q15 (retired). Not needed: Q4 and Q5 (no copy). Still open: Q14 (how long the old public `brand-assets` bucket stays readable before the owner deletes it) and Q16 (what the 14-day notice and the 90-day deletion promise mean with no real academy on production) |
| Consequences | Production comes back on AWS only, empty, at a release-gate candidate. There is no rollback to Google Cloud: problems are fixed forward on AWS or restored from `production-aws`'s own RDS backups |
| Revival trigger | If Encore cannot run in me-central-1 or AWS refuses the quotas, the answer is a new ADR, not a switch back to Google Cloud |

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
  `PROD_ENCORE_ENV=production-aws` (lines 586 to 605 and 688 to 692) and `env=staging-aws` (lines 128 to 132); the
  Infisical sync already lists `staging-aws` and `production-aws` (infisical.md, line 66). The AWS stacks of
  `infra/platform` (CI roles, security, upload scan, budgets, status page, registry, CI cache, ops tools) are
  pinned to the KS account and me-central-1 (`infra/platform/runway.yaml` lines 28 to 40).
- **The first `staging-aws` failed on CloudFront** and was deleted on 18 Nov (uae-environment-checklist.md,
  "What stays as it is"): Encore reached me-central-1, but the new account was not yet allowed to create the
  CloudFront distribution Encore makes for the public `brand-assets` bucket.
- **Both clouds stay available (owner, 1 Dec ~15:30Z; CTO ruling).** The owner asked for a work tree that can
  run on either AWS or Google Cloud for data residency, keeping both available and switching to whichever is
  settled. The CTO set AWS in the UAE as the target and Google Cloud in Doha as kept ready. No signed academy
  contract fixes storage in Qatar (owner confirmed).
- **Where data is stored is stated in code and texts in many places.** The FIG-92 r0 inventory (1 Dec, read on
  `development` `57164a86b4`) found about 10,600 residency and cloud hits in about 1,350 files: the registry
  `packages/academorix/domain/src/core/platform/data-regions.ts`, `DATA_LOCATION` in
  `packages/academorix/domain/src/core/company-facts.ts`, the family consent's storage place
  (`packages/academorix/domain/src/core/safety/family-consent.ts` lines 95 to 110), the legal v2.2 texts, the
  landing, the console and the DPIAs. Today they say Doha, Qatar.

## Decision

### 0. Target, ready cloud and the switch (revision a3)

- **Target: AWS in the UAE**, the KS account, me-central-1, Encore environments `staging-aws` and `production-aws`
  (section 2).
- **Kept ready: Google Cloud in Doha**, me-central1, Encore environments `production-gcp` and `staging-gcp`.
  Their Encore environments, the `infra/gcp-*` code, the GCP runbooks and the GCP residency profile are not
  deleted while this decision stands (section 4.2, step 6). Ready does not mean the academies' data stays in
  Doha after a move: the hosting texts promise to delete the old region's copies, backups included, within 90
  days after a move is complete (DPA v1.0.1 section 8, `legal/v1.0.1/dpa.en.md` line 96; pilot agreement 6.9),
  and that promise holds unless a new legal version (ruling R1) changes it. Whether ready means warm (running
  and billed) or cold (re-created from code and Encore's environment when needed) is the owner's question Q15.
  While Google Cloud billing is closed (B1), it is neither.
- **The switch: one residency profile per environment** (FIG-92 r1; not built yet). Each Encore environment
  has exactly one profile with these fields: cloud (`gcp` or `aws`), region code (`me-central1` or
  `me-central-1`), storage country, display place (ruling R5) and the legal text set key (`v2.2-qatar`, live,
  or `uae-draft`, pending review and not servable). Every non-legal statement of where data is stored (the
  console's data-location line, the landing's hosting flag, docs) reads the profile; versioned legal and
  consent texts do not (ruling R1). Cloud-specific adapters are chosen by the profile, never by an `if cloud`
  in feature code: image safety (Google SafeSearch or Amazon Rekognition, ruling R2), the vision worker (CPU
  and GPU), the video store, the file scan and the public asset URLs. The registry is corrected with it: today
  region `uae` in `data-regions.ts` says `cloud: "aws"` and `me-central-1` but hosting "Doha, Qatar" (finding
  F6); r1 makes `uae` AWS me-central-1 "United Arab Emirates" and adds `qatar` as GCP me-central1 "Doha, Qatar"
  for `production-gcp` and `staging-gcp`. A residency type that reaches an Encore endpoint is a written-out
  union, never computed from a const array (finding F7).
- **A switch moves an environment's data from one cloud to the other**, in either direction, with the
  residency-switch runbook (FIG-92 r1, both directions). Sections 3 and 4 of this ADR are its first use, GCP
  Doha to AWS UAE, and [gcp-to-aws-cutover.md](../runbooks/gcp-to-aws-cutover.md) holds those steps.

#### 0.1 The CTO's rulings on the FIG-92 r0 inventory (1 Dec ~15:40Z, binding for r1)

| # | Ruling | Where this ADR applies it |
| --- | --- | --- |
| R1 (F3) | Storage words inside **any versioned legal or consent text** never follow the profile: the family consent (its storage place was set in version 2026-11-28.1 and is unchanged in the current 2026-11-29.1, `family-consent.ts` lines 95 to 110), the privacy policy, the DPA and the trust-page claims under legal v2.2. r1 makes them refuse to change without a new legal or consent version: a test switches the profile with the same version and the build or check fails, naming the text. A residency switch therefore needs that new version and the 14-day notice; whether guardians re-consent or get notice is decided by the owner and the privacy lead at switch time. It is a hard step of the residency-switch runbook. Only non-legal statements (the console's data-location line, docs and the like) read the profile directly | precondition P8; section 5, B7; the cutover runbook, phase 0 |
| R2 (F1) | **Image safety on AWS is Amazon Rekognition in eu-west-1 (Ireland)**: there is no me-central-1 endpoint. Transient analysis only (`DetectModerationLabels`; no collections; nothing stored), behind the **same US/EU-processing-with-consent gate** as the other processing outside the storage region, and named in the sub-processor list and the DPIA addendum **draft**. Wherever the gate is off, the default stays **fail-closed**: the photo is held for a moderator. Later, an in-region option: an open moderation model on our own GPU in me-central-1 | precondition P3; section 6 |
| R3 (F4) | There is no "Stackra KMS" item in this ADR. The real check is any Google Cloud KMS key or Workload Identity Federation (GitHub OIDC to Google Cloud) used by Academorix CI or infrastructure, listed from the r0 inventory | section 1.3; the cutover runbook |
| R4 (F5) | This ADR is revised (AWS UAE target, GCP Doha ready, the dual-cloud switch, R1 and R2) and lands docs-only before r1 | this revision |
| R5 | Display words: AWS is "United Arab Emirates" or "UAE", with **no city** (we never claim what we cannot show); Google Cloud keeps "Doha, Qatar" | section 0; section 2, Residency |
| R6 | F2 accepted: on AWS, until r1's adapter lands, `chooseImageModeration` returns no provider (`services/community/community/src/modules/feed/services/image-scan/registry.ts` lines 21 to 28), so every community photo is held for a moderator (fail-closed). F6 and F7 are fixed in r1 as section 0 says | precondition P3 |
| Cutover rule (~15:25Z) | Production does not restart, on AWS or on Google Cloud, until hotfix #6 (consent given by an athlete's own login) is merged on `main`. A hard step in the residency-switch runbook and in the cutover runbook | precondition P9 |

Where the 14-day notice is written: the ruling calls it the notice that v2.2 promises. On `development` it is
in DPA v1.0.1 (`legal/v1.0.1/dpa.en.md` line 96), the pilot agreement (6.8) and the DPA v1.1 draft
(`dpa-v1.1-draft.md` line 36); the English v2.2 texts in `legal/v2.2/` carry no 14-day line (read 1 Dec). The
privacy lead confirms which text binds before the first switch (Q16).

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

Encore Cloud lists no `staging-aws` or `production-aws` environment today (environments: `development`, `pr:1087`,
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

#### 1.3 Google Cloud KMS keys and Workload Identity Federation (ruling R3)

The check of ruling R3, from the FIG-92 r0 inventory (Part 1 section 5, rows KMS and Workload identity) and
re-read on `development` on 1 Dec. **Application code uses no KMS key** (KMS: none in `services/`). The
infrastructure and CI uses below exist, so they are listed rather than recorded as "none":

| Item | What it is | State | Source |
| --- | --- | --- | --- |
| Cloud KMS key ring `academorix-vision` with keys `video`, `eval`, `models` (me-central1, CMEK for the three vision buckets) | Google Cloud KMS, infrastructure | code only, never applied (gcp-vision.md, Status) | `infra/gcp-vision/main.tf` lines 99, 106, 126, 141; `infra/gcp-vision/scripts/bootstrap.sh` lines 108, 168, 189 (the API, the create permissions and `roles/cloudkms.admin` for the deploy account) |
| Workload Identity pool `github`, provider `academorix-legacy` (GitHub OIDC to the `tf-plan` / `tf-deploy` service accounts), per project: academorix-staging, academorix-prod, figentra-ops | WIF, CI | made by the bootstrap script; whether each pool exists in the projects today is not visible from the repository | `infra/gcp-bootstrap.sh` lines 251 and 264; `infra/gcp-app/runway.yaml` lines 38, 41, 45 (`GCP_STAGING_WIF_PROVIDER`, `GCP_PRODUCTION_WIF_PROVIDER`, `FIGENTRA_OPS_PRODUCTION_WIF_PROVIDER`); `.github/workflows/infra-gcp.yml` lines 174, 274, 351, 432, 497, 556; gcp-infra.md lines 90 and 361 |
| Workload Identity provider `academorix-vision` (GitHub OIDC to the vision deploy accounts) | WIF, CI | made by the vision bootstrap; the root is never applied | `infra/gcp-vision/scripts/bootstrap.sh` line 120; `infra/gcp-vision/runway.yaml` lines 37 and 40 (`GCP_VISION_STAGING_WIF_PROVIDER`, `GCP_VISION_PRODUCTION_WIF_PROVIDER`); `.github/workflows/infra-gcp-vision.yml` lines 151, 250, 312, 373, 462 |

Not WIF, but keyless in the same way: the backend's own Google calls (Cloud Vision SafeSearch, the GCS video
store's `signBlob`) take a token from the Cloud Run metadata server (`safesearch.ts`, `gcs-video.function.ts`
line 164). On AWS the equivalents are GitHub OIDC to AWS roles (the `infra/platform` CI stacks) and the
services' task roles (appendix A, class c). While Google Cloud is kept ready (section 0), these pools and
providers stay; they go only if the owner drops Google Cloud.

### 2. AWS target: Encore on AWS in the KS account, me-central-1

Two Encore environments, created in Encore Cloud and connected to the KS account, both in me-central-1, with
the names CI already uses: **`staging-aws`** (test and synthetic data only) and **`production-aws`** (production).
`STAGING_ENCORE_ENV=staging-aws` and `PROD_ENCORE_ENV=production-aws` then make them the CI targets (backend.yml).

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

**Residency.** On the AWS profile, personal and special-category data are stored in me-central-1 only: RDS,
ElastiCache, S3 and Secrets Manager of `production-aws`. It is shown as "United Arab Emirates" or "UAE", with no
city (ruling R5). On the GCP profile they are stored in me-central1, shown as "Doha, Qatar". Cloudflare-first
is unchanged: Cloudflare runs everything that stores no personal data and the edge (Workers, maintenance mode,
Access); signed-in AI stays in Encore. Allowed processing outside the storage region stays as decided (AI in
the EU or the US, `runway.yaml` line 115; the GPU, section 6; on AWS, the photo check in eu-west-1 behind the
consent gate, ruling R2 and precondition P3). What leaves me-central-1, as on GCP: CloudFront serves the public `brand-assets` bucket (academy logos)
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

### 3. Data plan (rewritten 2 Dec 2026: an empty start)

**Amended 2 Dec 2026 (owner, export option A; CTO, ACA-3078).** No data is carried from Google Cloud into
production. There are no real academies on production, so `production-aws` starts empty. Revision a3's copy
plan (a data-only `pg_dump` / `pg_restore` per database, the `BYPASSRLS` migration role, per-table counts and
checksums, `rclone` for the buckets, the write-ahead replay journal and the stored-URL rewrite) is withdrawn.
It is in this file's history on `development` at `a1fb875006`.

**Schema by Encore, no rows from us.** `production-aws` is deployed at a release-gate candidate (P12). Encore
creates every database, its roles and the full schema by running every migration, so ownership, grants,
row-level security policies (`ENABLE` + `FORCE`) and `schema_migrations` are Encore's own. Before traffic,
every database shows the deployed commit's migration version and `dirty = false`. The tables hold only what
the migrations insert; no demo or seed data goes into production.

**Buckets start empty.** Encore creates `care-files`, `account-exports` (both private) and `brand-assets`
(public, behind CloudFront) in me-central-1. Nothing is copied from Google Cloud Storage, so no
`storage.googleapis.com` URL can be stored in `production-aws`. New public URLs point at the S3 bucket behind
CloudFront.

**Caches and Pub/Sub start empty.** Both caches are built as the app runs. The topics and queues start with
no messages, so there is nothing to drain on Google Cloud.

**Accounts start empty.** Nobody's account carries over. Academies, staff and families sign up or are
invited on AWS; test accounts are made again. Sign-in sessions from Google Cloud are not valid on AWS.

**Encryption and signing keys.** No encrypted or hashed row is carried over, so `production-aws` does not
need the same values as `production-gcp` for `SettingsEnvelopeKey`, `ProviderCredentialKey`,
`PhoneHashKey`, `BetterAuthSecret`, the signing keyrings and the others named in revision a3. The owner
decides whether they keep the old values or get new ones. Values go from Infisical to Encore by the sync, as
before; no value is ever written in a file.

**Backups from day 1.** RDS automated backups and point-in-time restore cover `production-aws` from its first
deploy. The runbook is [rds-backups-and-restore.md](../runbooks/rds-backups-and-restore.md) (P5). Its restore
test, the RDS restore drill, runs on `staging-aws` before go-live, on `production-aws` within 7 days of the
switch, then every quarter.

**What happens to the Google Cloud data.** It is not read and not copied. The leftovers (the Cloud SQL
instances and the backup `1796202091452`, the buckets, the `account-exports` binding, the Doha copies) are
deleted only on the owner's word, never by an agent. The list is in
[gcp-to-aws-cutover.md](../runbooks/gcp-to-aws-cutover.md).

**Rollback.** There is no rollback to Google Cloud: it is retired. Before the domain moves, nothing has
changed for users (production already answers 503). After it, a problem is fixed forward on AWS, or the data
is restored from `production-aws`'s own backups with the RDS runbook.

### 4. Cutover

#### 4.1 Preconditions

The cutover (step 1 of section 4.2 for `staging-aws` excepted) cannot start until every line below is done.
Each line names who builds or decides it and the issue that tracks it. FIG-92 lists them as its cutover
preconditions.

**Amended 2 Dec 2026 (empty start; CTO, ACA-3078).** The table below is revision a3's, kept as written, with
P2 and P7 marked withdrawn in place. With no data copied, the preconditions read as follows:

| # | After the amendment |
| --- | --- |
| P1 | Stays. "Running on production-gcp" no longer applies (no rolls): done when it runs on `staging-aws` and `production-aws` and a test alert from `staging-aws` is seen in Better Stack |
| P2 | **Withdrawn.** There is no copy, so there is no freeze window and no replay journal. The edge maintenance switch (ACA-2928) still covers the console, Ops and Oversight hosts |
| P3, P4, P6 | Stay as written |
| P5 | Written: [rds-backups-and-restore.md](../runbooks/rds-backups-and-restore.md). Done when one RDS restore drill on `staging-aws` is recorded with its timings |
| P7 | **Withdrawn.** Nothing is copied, so no `storage.googleapis.com` URL reaches `production-aws`. The old public `brand-assets` bucket is a Google Cloud leftover, deleted on the owner's word (Q14) |
| P8 | Stays. Production's stated storage place changes from Doha to the UAE, so the UAE legal set and the new consent versions are live before `production-aws` serves traffic. With no real academy on production, the privacy lead records whether any 14-day notice is owed (Q16) |
| P9, P10 | Stay. P10's GCP profile is used by no environment |
| P11 | Stays, with the CTO's own dated amendment on its row |
| P12 | **New: the release gate** (owner, 2 Dec ~10:45Z). `production-aws` is deployed only at a candidate commit that passed, on `staging-aws`, the full Encore suite with 0 new reds against the known list, STARTUP-SMOKE on the exact sha, and a click-through of sign-in and the main flows (console, mobile, family) by Lukas and the CTO. Who: Lukas and the CTO. Issue: FIG-88 |

| # | Precondition | Done when | Who | Issue |
| --- | --- | --- | --- | --- |
| P1 | **A cloud-independent safeguarding backlog alert.** Today the alert is a Cloud Monitoring policy on the `safety-dsl-rota` subscription's oldest unacknowledged age (`infra/gcp-app/monitoring.tf` lines 22 to 31), and it went down with GCP. Its replacement is app-level: an Encore cron in the safety service measures the oldest waiting DSL-rota item, alerts Better Stack and notifies the DSL rota through the existing safeguarding path, with neutral text and no child or case detail; a healthy run pings a heartbeat, so a dead cron or a failed measurement alerts too | landed on `development`, running on production-gcp and on `staging-aws`, and a test alert seen in Better Stack from `staging-aws` | agent lane `fix/safeguarding-backlog-alert-2026-12-01` (CTO-promoted 1 Dec, HIGH); lands through Lukas; the threshold matches the GCP policy's `dsl_rota_backlog_threshold_seconds` | the safeguarding issue that lane names; FIG-92 |
| P2 | **Withdrawn 2 Dec 2026 (empty start; see the amendment above).** **The API write-freeze switch.** A flag-guarded read-only mode: writes answer `503` with `Retry-After`, reads are served, health endpoints work. Webhooks answer `503` too (providers retry onto AWS after the cutover). Safeguarding and emergency writes are never refused, and each is also appended to an encrypted write-ahead replay journal that is replayed into `production-aws` after the final copy (section 3). Sign-in stays open; its session rows are dropped. Crons pause during the freeze except the safety crons, whose writes are journaled. Only the platform operator can switch it, and each switch is audited. The edge maintenance switch (ACA-2928) still covers the console, Ops and Oversight hosts | landed with its replay tool, deployed to production-gcp with the flag OFF, switched on and off once on `staging-aws` | agent lane `feat/api-write-freeze-2026-12-01` (HIGH; ships with its flag off in production; lands after Window B with the migration) | FIG-88, ACA-96; FIG-92 |
| P3 | **Image safety on AWS (ruling R2): Amazon Rekognition `DetectModerationLabels` in eu-west-1 (Ireland).** Rekognition is **not offered in me-central-1** (nor in me-south-1). AWS's [Rekognition endpoints page](https://docs.aws.amazon.com/general/latest/gr/rekognition.html), read 1 Dec 2026, lists no Middle East region except il-central-1 (moderation only). eu-west-1 keeps the check in the EU, where today's check runs (Google Vision's EU endpoint, `safesearch.ts` lines 13 to 22), and has the highest default rate (50 transactions per second). The code comment there calls the EU processing disclosed, but the legal v2.2 sub-processor lists (`privacy.en.md`, `dpa.en.md`) name no image-moderation processor (read 1 Dec), so the drafts below add it. **Transient only:** `DetectModerationLabels` on the photo's bytes in the request body; no face collections and nothing stored by us; the provider must not keep the image for its own use, which the KS account's AWS Organizations AI services opt-out policy must cover for Rekognition. No name, user id, academy id, caption or file key goes with the image, and only the moderation labels come back. A community photo can show identifiable people, children among them, so the image is personal data. **Gate:** the call is made only behind the **same US/EU-processing-with-consent gate** as the other processing outside the storage region. **Fail-closed:** wherever the gate is off, or until r1's adapter lands (ruling R6), the photo is held for a moderator. **Sub-processor list and DPIA:** Amazon Rekognition (eu-west-1, image moderation, transient) is named in the sub-processor list and the DPIA addendum as a **draft**, for the owner and the privacy lead (Q13). The hold policy (LIKELY or VERY_LIKELY adult, violence or racy content holds) maps to Rekognition's top-level categories and a confidence threshold, set in the rehearsal. Credentials: the service's role if Encore allows it (Q1), else a new secret pair through the normal secret process. **Later, in region:** an open moderation model on our own GPU in me-central-1 (section 6) would keep the check in the UAE | the adapter is built by FIG-92 r1 and selected by the AWS profile; on `staging-aws` a clean photo passes and a held test image is held with the gate on, and every photo is held with the gate off; the sub-processor and DPIA drafts are written; the opt-out policy is set | FIG-92 r1 builds it; the owner and the privacy lead sign off the drafts (Q13) | FIG-92 |
| P4 | **The vision store and jobs move.** The video store moves from GCS (`gcs-video.function.ts`) to an S3 bucket in me-central-1, and the CPU job runner moves from the Cloud Run Admin API client (`cloudrun-client.function.ts`) to an ECS task on Fargate in me-central-1. The GPU runs on Modal until the AWS G and VT quota is granted (section 6); production's runner stays `fake` until then | S3 store and ECS runner landed, a synthetic clip analysed end to end on `staging-aws` | agent lane (to be started); the owner raises the quota (B3) | FIG-92 |
| P5 | **A backups-and-restore runbook for RDS.** [backups-and-restore.md](../runbooks/backups-and-restore.md) covers Cloud SQL only. The RDS version covers automated backups and PITR retention (7 days or more, as on Cloud SQL), manual snapshots before the window, a restore into a NEW instance, and a restore drill on `staging-aws` with the restore check (`restore-check.script.mjs`) | runbook landed, one restore drill on `staging-aws` recorded with its timings | agent lane (docs) writes it; the owner runs the drill commands | FIG-92 |
| P6 | **Rename the `video-batch-poll` cron title**, because the AWS Batch stack was retired on 27 Nov. It is **already done in code**: commit `d9bcf93051` (28 Nov) titles it "Video analysis: reconcile remote jobs (timeouts, lost callbacks, leftover outputs)" (`services/vision/video-analysis/src/infra/cron.ts` line 24, the Ops cron catalogue line 901). Production-gcp still runs `a69f0d87c1`, which has the old "reconcile AWS Batch jobs" title | the AWS environments run a commit that contains `d9bcf93051` (true of any commit carrying P1 and P2) | none left to build; checked in the `production-aws` cron listing | FIG-92 |
| P7 | **Withdrawn 2 Dec 2026 (empty start; see the amendment above).** **A scan for stored `storage.googleapis.com` URLs before ANY GCP deletion.** The known source is public `brand-assets` URLs (`brand-assets.function.ts` lines 41 and 42: academy logos and site share images), which can sit in database columns, Sanity documents, cached site pages and sent emails. The scan is read-only: every text and JSON column of every database, read through the `BYPASSRLS` role, plus the Sanity datasets. **Plan:** stored URLs are rewritten in the freeze, after the copy, from the GCS prefix to the new public URL of the S3 bucket behind CloudFront, column by column, with a count of 0 left as the check. Sent emails cannot be rewritten, so the GCS `brand-assets` bucket stays publicly readable until the owner decides (Q14), and its deletion waits for that answer | scan result recorded (counts per column, no values), rewrite rehearsed on `staging-aws` | agent lane (script, read-only on production); the owner decides how long the old public bucket stays | FIG-92 |
| P8 | **A new legal and consent version for the UAE, and the 14-day notice (ruling R1).** The storage words of the family consent, the privacy policy, the DPA and the trust page do not follow the profile, so moving production's storage from Doha to the UAE needs the UAE legal set (`uae-draft`, written by r1 from v2.2 with only the storage facts changed, pending review) approved and made live as a new version, a new family consent version, and the academies' 14-day written notice sent before the move starts. Whether guardians re-consent or get notice is decided at switch time | the new versions are live, the notice was sent at least 14 days before the window, the re-consent or notice decision is recorded | the owner and the privacy lead (Qossai reviews the UAE diff list); r1 writes the draft set | FIG-92 |
| P9 | **Hotfix #6 merged on `main`** (consent given by an athlete's own login; CTO cutover rule, ~15:25Z). Production does not restart on AWS or on Google Cloud before it | merged on `main` and in the commit deployed in step 3 | the hotfix lane; landed by Lukas | hotfix #6 |
| P10 | **The residency profile (FIG-92 r1) landed.** `staging-aws` and `production-aws` carry the AWS profile (me-central-1, "United Arab Emirates" / "UAE", no city), `production-gcp` and `staging-gcp` the GCP profile ("Doha, Qatar"); every non-legal place that states where data is stored reads it; the planted test proves a wrong profile cannot state the wrong country; the residency-switch runbook (both directions) exists | landed on `development` and in the commit deployed in step 3 | FIG-92 r1 (HIGH; its flag is named by r1) | FIG-92 |
| P11 | Bedrock off at launch; P11 applies only if Bedrock is turned on (CTO, 2 Dec 2026, FIG-88). **The production AI provider matches legal v2.2.** Before production serves traffic again, read the production AI provider setting (ACA-2391: GLM-5 on Bedrock, set by a direct DB write on 26 Nov) and set it to a route that matches legal v2.2 (Bedrock in eu-west-1, Ireland), or switch AI off. The CTO runs that production read and change with the owner's word, at cutover (CTO 1 Dec ~21:20Z) | the production setting read and recorded (provider, model, region; no personal data), and either an eu-west-1 route or AI off | the CTO, owner's word | ACA-2391, FIG-92 |

#### 4.2 Steps

**Rewritten 2 Dec 2026 (empty start; CTO, ACA-3078).** Revision a3's steps (the copy rehearsal, the
write-freeze window, Google Cloud read-only for 7 days, then kept ready) are withdrawn; they are in this
file's history at `a1fb875006`. The runbook is [gcp-to-aws-cutover.md](../runbooks/gcp-to-aws-cutover.md).

1. **`staging-aws` first.** Create, connect, size, sync secrets, deploy the current `development` commit,
   load seed and synthetic data only (no `staging-gcp` data is copied; Q6 answered). Smoke: `/health`,
   sign-in, one write per service area, a file upload and signed download, a Pub/Sub round trip (the pub/sub
   canary heartbeat), a cron tick (the Better Stack scheduler heartbeat), the maintenance switch, the
   image-safety check with the consent gate on and off (P3), the data-location line showing "United Arab
   Emirates" with no city (P10), then **the T3 trace check** (section 4.3). Then the first RDS restore drill
   (P5).
2. **The release gate on `staging-aws`** (P12): one candidate commit passes the full suite with 0 new reds,
   STARTUP-SMOKE on its exact sha and the click-through.
3. **`production-aws`, before traffic**, once P1, P3 to P6 and P8 to P12 are done: deployed empty at that
   candidate through backend.yml with `PROD_ENCORE_ENV=production-aws` and the owner's production approval;
   secrets synced; every database at the commit's migration version, not dirty; backups checked (the RDS
   runbook, section 2); smoke-tested with no traffic; T3 passed.
4. **Switch.** Encore: move the custom domain `api.academorix.com` to `production-aws`. The Cloudflare record
   stays a DNS-only CNAME to `custom-domain.encr.app` unless Encore gives a new target, in which case the
   record changes in Cloudflare (owner's DNS token). Web apps call `api.academorix.com` (`API_ORIGIN` in the
   console's `wrangler.jsonc`), so no frontend deploys. The production AI provider is set at this point
   (P11).
5. Smoke on production (as step 1, read-mostly, a test academy for the writes), the T3 trace check, Better
   Stack heartbeats green (the safeguarding backlog heartbeat of P1 included), then maintenance off. Sign-up
   is open on AWS. There is no rollback to Google Cloud; problems are fixed forward or restored from
   `production-aws`'s own backups.
6. **After.** The first automated backup is checked the next day, and the production restore drill runs
   within 7 days. Google Cloud is retired: no rolls, and its leftovers are deleted only on the owner's word
   (section 3; the list is in the runbook). `runway.yaml` and `services/runway.yaml` are updated to say AWS
   me-central-1 is the only home.

#### 4.3 The T3 trace check

T3 proves that the new environment's traces keep no secret or personal value from a request. It runs on
`staging-aws` (step 1), on `production-aws` before any traffic (step 3) and on production after the switch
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
| B4 | **Encore AWS environments.** Create `staging-aws` and `production-aws` in Encore Cloud (Fargate, RDS), connect the KS account through the IAM role with Encore's external ID, region me-central-1, right-size (uae-environment-checklist.md steps 11, 11b, 12) | owner | The role is the only cross-account access; agents never run `aws` or `encore` against the account |
| B5 | **Secrets per environment.** 124 names ([appendix A](#appendix-a-secret-names-on-aws)): 5 are not needed; 14 needed ones carry `type:production` and follow a new production environment by themselves; the other 105 needed ones are bound to `production-gcp`'s id and must be set for `production-aws` (97 if the 8 AWS key secrets of class c are replaced by roles); staging the same for `staging-aws` | owner (values), the sync script | Infisical → Encore sync (infisical.md); values never typed by hand; the keys in section 3 must be identical |
| B6 | Encore confirms me-central-1 support and node types (Q1) | owner or CTO with Encore | |
| B7 | Privacy: the move from Doha to the UAE changes the stated storage location | owner, privacy lead | Ruling R1 and precondition P8: versioned legal and consent texts change only through a new version and the 14-day notice; re-consent or notice is decided at switch time. Also the DPIAs (video, venue recorder), the records of processing and the sub-processor list (Rekognition, P3, as a draft); the UAE was always the stated target (`runway.yaml` line 17) |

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
- **Image moderation in region, later (ruling R2):** once a GPU runs in me-central-1, an open moderation model
  on it could replace Rekognition in eu-west-1, so the photo check stays in the UAE. Not planned yet.
- The vision worker, the video store and the GPU region are adapters chosen by the residency profile (section
  0), so the GCP path (Cloud Run in Doha, the GPU in europe-west4) stays available while Google Cloud is kept
  ready.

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

| Component (`production-aws`) | Right-sized | Encore defaults |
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
| **`production-aws`, per month** | **about 280** (about 385 with Multi-AZ and two tasks) | **about 1,070** |
| `staging-aws`, right-sized, the same shape | about 280 | |
| `infra/platform` stacks (checklist: ops tools running / paused) | about 330 / about 130 | |
| One-off migration: a DMS instance or an EC2 runner for a few days; GCS egress is billed by Google | tens of US$ (A) | |
| Video GPU on Modal (development) | per second of use; no fixed cost | |

### 8. Open questions

For the owner:

- **Q12** Keep or drop the GCP data: re-enable billing for the migration window? (B1)
- **Q10** Multi-AZ for `production-aws`'s database from day 1 (about +US$57 a month), now that production holds real
  children's data?
- **Q6** Any staging-gcp data worth keeping, or start `staging-aws` from seed data only?
- **Q11** Delete figentra-ops on GCP, or move Chatwoot, Twenty and GlitchTip to the AWS stacks of
  `infra/platform` that already describe them (ADR 0044)? Was figentra-ops ever applied?
- **Q13** (with the privacy lead) Approve Amazon Rekognition in eu-west-1 (transient, behind the
  US/EU-processing-with-consent gate) as the image-safety processor on AWS, and the sub-processor and DPIA
  addendum drafts (ruling R2, P3).
- **Q14** How long the old public `brand-assets` bucket on GCS stays readable for links in emails already
  sent (P7).
- **Q15** Google Cloud kept ready: warm (the environments keep running and are billed) or cold (re-created
  from code and Encore's environment when a switch back is wanted)? (section 0)
- **Q16** (with the privacy lead) Which text carries the 14-day notice and the 90-day deletion of the old
  region's copies under legal v2.2, and do the new UAE versions keep them? Re-consent or notice for the
  guardians at the switch (ruling R1, P8).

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

The code and docs the cutover depends on are now the preconditions P1 to P10 (section 4.1), tracked by
FIG-92. FIG-92 r1 builds the residency profile, the cloud adapters, the pending UAE legal set and the
residency-switch runbook (section 0, P3, P8, P10). Left for the orchestrator's Backlog:

- `runway.yaml`, `services/runway.yaml` and the `infra-gcp*` units updated to say AWS is the target and
  Google Cloud is kept ready (retired only if the owner drops Google Cloud); `infra/gcp-vision` gets an AWS
  twin with P4.
- The T3 trace check (section 4.3) has no script yet; until one exists it is run by hand from section 4.3.

## Consequences

- AWS is the target for the backend, the scan, the ops tools and the video store; on the AWS profile personal
  data is stored in the UAE only (processing outside it: the AI routes and the GPU as disclosed, and the
  photo check in eu-west-1 behind the consent gate once the sub-processor and DPIA drafts are approved, Q13).
- Google Cloud in Doha stays ready, and the residency profile makes the choice a switch, not a rewrite: one
  profile per environment, adapters chosen by it, and non-legal statements of the storage place reading it.
  Versioned legal and consent texts never follow it, so every switch of production's storage country needs a
  new legal and consent version and the 14-day notice (ruling R1).
- Production answers 503 today (billing closed) and comes back either on GCP (billing restored) or on AWS once
  B1 to B5 and P1 to P10 are done; on either cloud, not before hotfix #6 is merged on `main` (P9). The order is
  fixed by the blockers, not by engineering.
- Encore keeps owning the infrastructure, so the move is mostly configuration; the real work is the data copy
  and the preconditions of section 4.1 (the safeguarding alert, the write freeze, image safety, the vision
  store and jobs, the legal versions, the residency profile).
- The owner's secret step shrinks to 105 names for `production-aws` (97 if Encore allows the task roles), out of
  124 (appendix A).
- Production costs about US$280 to 385 a month right-sized, plus staging and the platform stacks (section 7).
  Encore's default sizes would cost about US$1,070 for production alone, so right-sizing is part of B4.

## Revival trigger

Revisit if Encore cannot run in me-central-1 (Q1), if AWS refuses the quotas (B3), or if the owner settles
on Google Cloud in Doha as the production home: then production switches back with the residency-switch
runbook (AWS UAE to GCP Doha) and this ADR's target changes, while AWS is kept ready in the same way.

## Appendix A. Secret names on AWS

The 124 secret **names** of `production-gcp`, from Encore Cloud's read-only secret listing on 1 Dec 2026 (names,
selectors and dates only; no value was read or is written here). Each name is checked against the
`secret("…")` declarations under `services/` on the Window B tip. "Bound to" is the Encore selector: a
`type:production` secret follows any production environment, so `production-aws` gets it without a step; a secret
bound to the production-gcp environment id must be set again for `production-aws`.

Classes:

- **(a) needed on AWS as it is:** the same name, the same value from Infisical.
- **(b) not needed after the move.** None of the 124 is GCP-specific: every Google Cloud access (Cloud
  Vision, the GCS video store, the Cloud Run job client, the deploy) is keyless, through the metadata server
  or Workload Identity, so no Encore secret exists for it. The names in (b) are the ones no code declares on
  the tip any more; they are not set on AWS and go with the GCP project.
- **(c) replaced by an AWS equivalent:** static AWS key pairs that the backend uses today from outside AWS.
  Inside the KS account, the service's own task role can replace them, **if** Encore lets us grant those
  roles the extra permissions (Q1). Until Encore confirms it, they are set like class (a).

**Counts: (a) 111, (b) 5, (c) 8; 124 in all.** The owner's step for `production-aws`: 14 needed names follow by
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
