# 0044 — Platform infrastructure as code: self-hosted support, CRM and error tracking in the UAE, security baseline, upload scanning, status page and CI cache

- Status: Proposed
- Date: 2026-11-13
- Deciders: the owner (UAE residency, self-hosting, Infisical-only secrets, "everything automated, zero manual deploys"), Claude (design)
- Code: `infra/platform` (AWS CDK), `.github/workflows/infra-platform.yml`. Runbook: `docs/runbooks/infra-platform.md`.
- Related: ADR 0004 (malware scanning), ADR 0008 (Sentry, replaced here by GlitchTip), ADR 0043 (video worker
  CDK app; same versions, conventions and OIDC pattern).

## Context

Encore provisions its own AWS resources for `staging-aws` / `prod-aws` (KS account 393764321955, me-central-1).
Everything else the product needs on AWS was either manual (scan buckets and the scan IAM user, REMAINING-TASKS
18.5; the Bedrock user) or missing: a support inbox, a CRM for our own sales, error tracking without sending
crash data abroad, an account security baseline, budgets, a status page that survives a UAE outage, and a CI
build cache. The owner's rules: all personal data stays in the UAE; secrets live in Infisical, set by a human;
agents never deploy or touch AWS; production-grade from day one; nobody deploys by hand.

## Decision

### 1. One CDK app, twelve stacks, three regions

`infra/platform` (`@academorix/infra-platform`, aws-cdk-lib 2.274.0, constructs 10.8.1, aws-cdk 2.1146.1 — the
video worker's pins). Every stack is pinned to the account and a region (tests check it):

| Stack | Region | What |
| --- | --- | --- |
| `AcademorixInfraCi` | me-central-1 | GitHub OIDC roles: plan (read-only), deploy-staging, deploy-production |
| `AcademorixSecurity` | me-central-1 | alerts topic, CloudTrail, Access Analyzer, GuardDuty detector, AWS Config |
| `AcademorixUploadScan-<stage>` | me-central-1 | GuardDuty Malware Protection on the scan-staging bucket and Encore's upload buckets |
| `AcademorixOpsData-<stage>` | me-central-1 | VPC, PostgreSQL, Valkey, attachment buckets, secrets, AWS Backup |
| `AcademorixOpsApps-<stage>` | me-central-1 | Chatwoot, Twenty, GlitchTip and cloudflared on Fargate |
| `AcademorixBedrockAccess` | me-central-1 (IAM is global) | the `academorix-bedrock` user, no key |
| `AcademorixCiCache` | me-central-1 | Turborepo remote cache |
| `AcademorixStatus` | **eu-west-1** | Gatus status page (no personal data; outside the UAE so it survives a UAE outage) |
| `AcademorixBudgets` | **us-east-1** | AWS Budgets (`AWS::Budgets::Budget` is not in me-central-1's CloudFormation; no data) |

Personal data can only be in the me-central-1 stacks. The two non-UAE stacks hold check results and budget
definitions.

### 2. Self-host Chatwoot, Twenty and GlitchTip in the UAE

- **Why self-host:** support conversations (guardians, sometimes about a child), the sales pipeline (academy
  contacts) and crash reports would otherwise sit with SaaS vendors outside the UAE. Self-hosted in
  me-central-1 they stay under the same residency, keys and audit as the product. GlitchTip is
  Sentry-compatible, so the SDKs stay (ADR 0008's no-personal-data rules still apply); moving the DSNs is a
  follow-up.
- **Hosts:** `support.academorix.com` (Chatwoot; email channel at launch, the web/in-app widget later),
  `crm.academorix.com` (Twenty), `errors.academorix.com` (GlitchTip).
- **Images:** the official images, pinned by version and multi-arch digest (`src/constructs/images.ts`;
  chatwoot v4.19.1, twenty v2.57.1, glitchtip 6.2.6, cloudflared 2026.10.7). Upgrades are PRs.

### 3. Compute: ECS Fargate (Graviton), not one EC2 Docker host

One `m7g.large` host would cost roughly US$70 a month against about US$150 for the Fargate tasks. We take
Fargate: no host to patch or recover, one IAM role per task (each app reaches only its own bucket), rolling
deploys with circuit-breaker rollback, ECS Exec (audited, no SSH, no inbound port) for first-login admin
creation, and a failed task replaced automatically. All three images are multi-arch, so the tasks run on ARM64.

Layout: VPC with public subnets (the NAT gateway only), private subnets with egress (tasks), isolated subnets
(database, cache). Flow logs on. One NAT gateway by default (`ops.<stage>.natGateways`, 1–2).

**Data:** one RDS PostgreSQL 17 instance with a database and role per app (made by an idempotent `db-init`
container under an advisory lock), KMS-encrypted, TLS forced, 14-day automated backups, Multi-AZ by flag (on
for production), deletion protection and snapshot-on-delete in production; AWS Backup adds daily (35 days) and
monthly (1 year) recovery points in a KMS vault. **Cache:** ElastiCache Valkey (one small replication group,
one logical database per app), TLS required, AUTH token, encrypted at rest, a replica with failover when
Multi-AZ. A container Redis was rejected: Sidekiq and BullMQ queues must survive a restart, and a hardened
container with persistence costs about the same as a `cache.t4g.micro` while adding patching. **Files:** one
private bucket per app (KMS, versioned, lifecycle, access-logged, TLS only).

### 4. Ingress: Cloudflare Tunnel, no public inbound anything

`cloudflared` runs as a Fargate service (two connectors in production) and dials out to Cloudflare; public
hostnames map to Cloud Map names (`chatwoot.ops-production.internal:3000` …). No load balancer, no public IP
on any ops task, no security group open to an address range (tests). Tunnel tokens are Secrets Manager
entries the owner fills. Cloudflare Access can put SSO in front of the CRM and the admin parts later without
touching AWS. An ALB limited to Cloudflare's ranges was rejected: it costs more, still has public listeners,
and needs those ranges kept current.

### 5. Upload scanning: CDK owns everything around Encore's buckets

Encore creates its buckets (`care-files`, `brand-assets`, `account-exports`), so CDK never recreates them. Per
stage (`staging` ↔ `staging-aws`, `production` ↔ `prod-aws`), `AcademorixUploadScan-<stage>`:

- creates the scan-staging bucket the app copies into today (`academorix-scan-<staging|prod>-aws`, the names
  in `SCAN_BUCKET_BY_ENV_NAME`, ADR 0004 addendum; a test compares them), one-day expiry, SSE-S3;
- turns on GuardDuty Malware Protection for S3 with object tagging (`GuardDutyMalwareScanStatus`, the tag
  `scan.ts` reads) on that bucket **and on every Encore upload bucket** of the environment, each with its own
  service role scoped to its bucket;
- routes `THREATS_FOUND` (and `ACCESS_DENIED` / `FAILED`) scan results to the alerts topic;
- creates the files service's scan IAM user (copy, read tags, delete in its bucket; **no access key**);
- records what it protected in SSM (`/academorix/infra/<stage>/protected-upload-buckets`).

**Discovering Encore's bucket names.** They exist only after Encore provisions them, so the workflow
discovers them at every diff and deploy (`scripts/discover-encore-buckets.sh`): buckets in me-central-1 whose
name contains the logical name (`care-files`) and whose name or tags name the Encore environment. Exactly one
match is protected; none is a warning (protected on the first deploy after Encore creates it — the nightly
job notices); several fail the run rather than guess. If Encore's naming ever defeats this, the owner pins the
names in SSM `/academorix/infra/<stage>/encore-upload-buckets` and discovery is skipped. This beats a fixed
context value (goes stale silently) and an SSM-only design (a manual step for every environment). A test greps
`services/` for `new Bucket("…")` and fails until each bucket is classified as upload or not, so a new upload
bucket can't go unscanned.

With GuardDuty on the original, the app can later read the tag on `care-files` directly and drop the copy
(ADR 0004 "Revival trigger"); until then both are scanned (cost below). Risk: if Encore rewrites the bucket's
notification settings, GuardDuty's EventBridge hook stops; the plan's status turns non-active, which the nightly
drift job and GuardDuty's console show.

### 6. Every bucket CDK makes

One construct (`SecureBucket`): all public access blocked, ACLs disabled, a policy denying non-TLS and TLS < 1.2,
encryption (the stack's KMS key; SSE-S3 for access-log sinks and the scan copies), versioning, a lifecycle
(old versions, failed uploads, plus per-bucket expiry), and server access logs to the stack's log bucket.
Tests enforce each property on every bucket in every stack.

### 7. Status page: Gatus in eu-west-1

One Fargate task (ARM64, public subnet for outbound only, no inbound rule) runs Gatus, its config writer and
`cloudflared` (`status.academorix.com`). Config in the repo (`infra/platform/config/gatus.yaml`): the API and
staging API `/health`, the console hosts, the website, the three ops apps, certificates (alert 14 days before
expiry) and DNS through two public resolvers. History in SQLite on encrypted EFS (automatic backups). Alerts by
email through Resend SMTP, and Slack once its webhook secret has a value.

### 8. Security baseline, budgets, Bedrock

- **Security:** CloudTrail (all regions, file validation, KMS, 400-day bucket, CloudWatch copy with alarms for
  root use, console login without MFA, IAM policy changes, trail changes, KMS key disable/deletion), IAM Access
  Analyzer, GuardDuty threat detection (medium and up to the topic), AWS Config in a cheap profile (eight
  resource types, daily recording, nine managed rules). Account-level S3 Block Public Access is **not** set:
  Encore's `brand-assets` bucket is public by design.
- **Budgets:** the account, each `component` tag (ops-apps, security, upload-scan, status, ci-cache) and Bedrock
  usage, alerts at 50/80/100% actual and 100% forecast. The cost allocation tags are activated by a custom
  resource (best effort; AWS accepts a tag key only after billing has seen it).
- **Bedrock:** IAM user `academorix-bedrock`, allowed `bedrock:InvokeModel` / `InvokeModelWithResponseStream` on
  `zai.glm-5` in eu-north-1, `bedrock:CallWithBearerToken` only for `LONG_TERM` keys, `ListFoundationModels` in
  eu-north-1, and an explicit deny of everything else. The owner makes the long-term API key by hand.

### 9. Secrets

Three kinds, none ever in a template, output, log or file (tests):

1. **Generated by CloudFormation** (database passwords, app secret keys, the Valkey AUTH token, the CI cache's
   `TURBO_TOKEN`): `GenerateSecretString`, KMS-encrypted, never output.
2. **Owner-filled** (tunnel tokens, Resend SMTP keys, the optional Slack webhook): created with a random
   placeholder; the owner overwrites the value from Infisical (runbook §4).
3. **Owner-created outside AWS** (the scan user's access key → Encore secrets via Infisical; the Bedrock API
   key → Infisical).

Containers receive secrets only through ECS `secrets` (the agent resolves ARNs at start). Where an app wants a
URL with a password in it, the container's shell builds it from those variables.

### 10. Zero manual deploys

- **One manual step:** `infra/platform/scripts/bootstrap.sh`, run once by the owner with admin credentials:
  `cdk bootstrap` in me-central-1, eu-west-1 and us-east-1, the alert email into SSM, reuse of an existing
  GitHub OIDC provider (the video worker's), and `AcademorixInfraCi`.
- **`.github/workflows/infra-platform.yml`:** PRs get typecheck, template tests, a placeholder synth and a
  real `cdk diff` posted as a sticky comment (read-only plan role; a PR can't deploy: the role can't assume the
  CDK roles, read objects or read secret values). A merge to `main` deploys the staging stacks automatically,
  then every production and account-wide stack behind the `production` Environment approval — the only human
  click. Nightly: CloudFormation drift detection on every stack (opens or updates an `infra-drift` issue) and
  a `cdk diff` of `main` against what is deployed; if they differ (a new Encore bucket, a secret the owner just
  filled, a missed deploy) it queues a deploy run, which waits for the approval.
- **Services wait for their secrets.** `scripts/secrets-ready.sh` checks, by metadata only, that each owner-filled
  secret has a second version; until then that stack deploys with zero tasks, so a first deploy never fails on a
  placeholder token. A failed check fails the run; it never switches a running service off.

### 11. CI cache

`ducktors/turborepo-remote-cache` (open source) on Fargate with S3 storage through its task role, bearer-token
auth, behind a Cloudflare Tunnel at `turbo-cache.academorix.com`; artifacts expire after 14 days. Lambda with a
function URL was rejected: 6 MB request bodies are too small for turbo artifacts. CI reads `TURBO_API`,
`TURBO_TOKEN`, `TURBO_TEAM` from Infisical `/ci`.

## Consequences

Estimated monthly cost (US$, me-central-1 on-demand prices, eu-west-1 for the status stack; light pilot
traffic; check with the AWS Pricing Calculator before relying on it):

| Stack | Estimate | Main items |
| --- | --- | --- |
| Ops apps, production (data + apps) | **~375** | Fargate ARM 4.5 vCPU / 11 GB ≈ 150; RDS db.t4g.medium Multi-AZ + 50 GB gp3 ≈ 130; NAT gateway ≈ 42; Valkey 2× t4g.micro ≈ 23; logs, Container Insights, backups, KMS, secrets ≈ 30 |
| Ops apps, staging (off unless `OPS_APPS_STAGING=true`) | ~230 when on | single-AZ db.t4g.small, one Valkey node, same tasks, NAT |
| Security | ~15–30 | GuardDuty detector, Config items/evaluations, CloudTrail's CloudWatch copy, KMS |
| Upload scan, production | ~5–20 | GuardDuty Malware Protection per GB and per object (each upload scanned twice: copy + original) |
| Upload scan, staging | ~1–2 | same, test volume |
| Status (eu-west-1) | ~15 | 0.25 vCPU task, public IPv4, EFS, KMS, secrets |
| CI cache | ~25–40 | 0.5 vCPU task, public IPv4, S3 requests, data out to GitHub runners |
| Budgets (us-east-1) | ~0–4 | budgets, custom-resource Lambda |
| Bedrock access, CI roles | 0 | IAM only (Bedrock usage has its own US$200 budget) |
| **Total (production defaults)** | **~470** | Single-AZ production database and cache would save ~80 |

- Self-hosting means upgrades are ours: image bumps are PRs, the circuit breaker rolls back a bad one, and the
  status page watches the apps.
- The owner keeps four Cloudflare tunnels and a handful of secret values (runbook); everything else is code.
- Tunnel tokens are bearer secrets: anyone holding one can serve the hostname. They live only in Secrets
  Manager and Infisical.

## Revival trigger

Revisit if: monthly ops cost passes US$600 (consider one Graviton host with Docker for the apps); Encore exposes
object tags or a scanning hook (drop the scan copy); a managed UAE-resident equivalent of a tool appears; or the
apps need inbound traffic Cloudflare can't carry.
