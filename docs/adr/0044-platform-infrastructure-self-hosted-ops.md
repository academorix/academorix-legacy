# 0044 — Platform infrastructure as code: self-hosted support, CRM and error tracking in the UAE, security baseline, upload scanning, status page and CI cache

- Status: Proposed; support part superseded by ADR 0055
- Superseded by: ADR 0055 (the support part), 2026-11-16
- Date: 2026-11-13 (revised the same day after the #887 review and the owner's Lean decision)
- Deciders: the owner (UAE residency, self-hosting, Infisical-only secrets, "everything automated, zero manual
  deploys", the Lean cost profile), Claude (design)
- Code: `infra/platform` (AWS CDK), `.github/workflows/infra-platform.yml`. Runbook: `docs/runbooks/infra-platform.md`.
- Related: ADR 0004 (malware scanning), ADR 0008 (Sentry, replaced here by GlitchTip), ADR 0045 (video worker
  CDK app; same versions, conventions and OIDC pattern).

## Context

Encore provisions its own AWS resources for `staging-aws` / `prod-aws` (KS account 393764321955, me-central-1).
Everything else the product needs on AWS was either manual (scan buckets and the scan IAM user, REMAINING-TASKS
18.5; the Bedrock user) or missing: a support inbox, a CRM for our own sales, error tracking without sending
crash data abroad, an account security baseline, budgets, a status page that survives a UAE outage, and a CI
build cache. The owner's rules: all personal data stays in the UAE; secrets live in Infisical, set by a human;
agents never deploy or touch AWS; production-grade from day one; nobody deploys by hand.

## Decision

### 1. One CDK app, thirteen stacks, three regions

`infra/platform` (`@academorix/infra-platform`, aws-cdk-lib 2.274.0, constructs 10.8.1, aws-cdk 2.1146.1 — the
video worker's pins). Every stack is pinned to the account and a region (tests check it):

| Stack | Region | What |
| --- | --- | --- |
| `AcademorixInfraCi` | me-central-1 | GitHub OIDC roles: plan (read-only), deploy-staging, deploy-production |
| `AcademorixSecurity` | me-central-1 | alerts topic, CloudTrail, Access Analyzer, GuardDuty detector, AWS Config |
| `AcademorixRegistry` | me-central-1 | ECR pull-through cache for Docker Hub |
| `AcademorixUploadScan-<stage>` | me-central-1 | GuardDuty Malware Protection on the scan-staging bucket and Encore's upload buckets |
| `AcademorixOpsData-<stage>` | me-central-1 | VPC, PostgreSQL, Valkey, attachment buckets, secrets, AWS Backup |
| `AcademorixOpsApps-<stage>` | me-central-1 | Chatwoot, Twenty, GlitchTip and cloudflared on Fargate |
| `AcademorixBedrockAccess` | me-central-1 (IAM is global) | the `academorix-bedrock` user, no key |
| `AcademorixCiCache` | me-central-1 | Turborepo remote cache (read-only and read-write servers) |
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
  chatwoot v4.19.1, twenty v2.57.1, glitchtip 6.2.6, cloudflared 2026.10.7). Upgrades are PRs. They are pulled
  through an **ECR pull-through cache** in me-central-1 (`AcademorixRegistry`) once its Docker Hub credential is
  filled (the rule is created) and the owner has pulled one image through it and set
  `/academorix/infra/registry-verified` (the apps switch): the same digests, without Docker Hub's rate limits or
  outages in a deploy.

### 3. Compute: ECS Fargate (Graviton), not one EC2 Docker host; the Lean profile

One `m7g.large` host would cost roughly US$70 a month against about US$120 for the Lean Fargate tasks. We take
Fargate: no host to patch or recover, one IAM role per task (each app reaches only its own bucket), rolling
deploys with circuit-breaker rollback, ECS Exec (audited, no SSH, no inbound port) for first-login admin
creation, and a failed task replaced automatically. All images are multi-arch, so the tasks run on ARM64.

Layout: VPC with public subnets (the NAT gateway only), private subnets with egress (tasks), isolated subnets
(database, cache). Flow logs on. One NAT gateway (kept in Lean: public IPs on the tasks would save about US$13 a
month and widen the exposure).

**Data:** one RDS PostgreSQL 17 instance (major pinned; RDS keeps the minor current) with a database and role per
app, made by an idempotent `db-init` container under an advisory lock that keeps the password out of the server
log; KMS-encrypted, TLS forced, 14-day point-in-time recovery, deletion protection and snapshot-on-delete in
production; AWS Backup adds daily (35 days) and monthly (1 year) recovery points in a KMS vault. **Cache:**
ElastiCache Valkey (one logical database per app), TLS required, AUTH token, encrypted at rest. A container
Redis was rejected: Sidekiq and BullMQ queues must survive a restart, and a hardened container with persistence
costs about the same as a `cache.t3.micro` (me-central-1 offers no `cache.t4g.*`; amended 2026-11-18, the
default in `infra/platform/src/config.ts`) while adding patching. **Files:** one private bucket per app.

**Lean is the production default (owner decision 2026-11-13):** single-AZ `db.t4g.medium` (PITR and AWS Backup
kept; Multi-AZ is one flag, `ops.production.multiAz=true`), one Valkey node, GlitchTip `all_in_one` (worker inside
the web task), 1 GB workers, one cloudflared connector, Container Insights off, the CI cache at 0.25 vCPU / 0.5 GB.
`INFRA_PROFILE=enterprise` restores Multi-AZ, a Valkey replica with failover, a separate GlitchTip worker, 2 GB
workers, two connectors and Container Insights; each item is also its own flag.

### 4. Ingress: Cloudflare Tunnel, no public inbound anything

`cloudflared` runs as a Fargate service and dials out to Cloudflare; public hostnames map to Cloud Map names
(`chatwoot.ops-production.internal:3000` …). No load balancer, no public IP on any ops task, no security group
open to an address range, and cloudflared's only group is the tunnel's (it can't reach the database or cache)
(tests). Tunnel tokens are Secrets Manager entries the owner fills. An ALB limited to Cloudflare's ranges was
rejected: it costs more, still has public listeners, and needs those ranges kept current.

**The apps never start before Cloudflare Access protects them.** Chatwoot and Twenty give their first admin to
whoever arrives first, so the services stay at zero tasks until the owner sets SSM
`/academorix/infra/<stage>/access-ready` to `true` after configuring Access (runbook §5), on top of the secrets
being filled. Chatwoot's own rate limits are on (`ENABLE_RACK_ATTACK`), and a Cloudflare rate-limiting rule guards
`/auth/sign_in` and `/super_admin/sign_in` at the edge.

### 5. Upload scanning: CDK owns everything around Encore's buckets

Encore creates its buckets (`care-files`, `brand-assets`, `account-exports`), so CDK never recreates them. Per
stage (`staging` ↔ `staging-aws`, `production` ↔ `prod-aws`), `AcademorixUploadScan-<stage>`:

- creates the scan-staging bucket the app copies into today (`academorix-scan-<staging|prod>-aws`, the names
  in `SCAN_BUCKET_BY_ENV_NAME`, ADR 0004 addendum; a test compares them), one-day expiry, SSE-S3;
- turns on GuardDuty Malware Protection for S3 with object tagging (`GuardDutyMalwareScanStatus`, the tag
  `scan.ts` reads) on that bucket **and on every Encore upload bucket** of the environment, each with its own
  service role scoped to its bucket and a logical id derived from the bucket name (never its position);
- routes `THREATS_FOUND` (and `ACCESS_DENIED` / `FAILED`) scan results to the alerts topic;
- creates the files service's scan IAM user (copy, read tags, delete in its bucket; **no access key**);
- records what it protected in SSM (`/academorix/infra/<stage>/protected-upload-buckets`).

**Discovering Encore's bucket names.** They exist only after Encore provisions them, so the workflow discovers
them at every diff and deploy (`scripts/discover-encore-buckets.sh`): buckets in me-central-1 whose name contains
the logical name (`care-files`) and whose name or tags name the Encore environment. Exactly one match is
protected; several fail the run rather than guess. None is a warning on staging, but **fails on production**:
an unscanned production upload bucket must be a decision, so the owner pins the names (or `none` while
`prod-aws` doesn't exist) in SSM `/academorix/infra/<stage>/encore-upload-buckets`. A test greps `services/` for
`new Bucket("…")` and fails until each bucket is classified as upload or not.

With GuardDuty on the original, the app can later read the tag on `care-files` directly and drop the copy
(ADR 0004 "Revival trigger"); until then both are scanned. Risk: if Encore rewrites the bucket's notification
settings, GuardDuty's EventBridge hook stops; the plan's status turns non-active, visible in the console and to
the nightly drift job.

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
email through Resend SMTP, and Slack once its webhook secret has a value. It pulls from Docker Hub directly so it
doesn't depend on the UAE region.

### 8. Security baseline, budgets, Bedrock

- **Security:** CloudTrail (all regions, file validation, KMS with CloudTrail's documented key-policy statements
  bound to our trail ARN, 400-day bucket, CloudWatch copy with alarms for root use, console login without MFA,
  IAM policy changes, trail changes, KMS key disable/deletion), IAM Access Analyzer, GuardDuty threat detection
  (medium and up to the topic), AWS Config in a cheap profile (S3, security groups, RDS, KMS, CloudTrail; daily
  recording; nine managed rules; no IAM types, which regions launched after 2022 can't record). Account-wide
  services that already exist are detected by `bootstrap.sh` and skipped. Account-level S3 Block Public Access is
  **not** set: Encore's `brand-assets` bucket is public by design.
- **Budgets:** the account, each `component` tag (ops-apps, security, upload-scan, status, ci-cache, video-worker) and Bedrock
  usage, alerts at 50/80/100% actual and 100% forecast. The cost allocation tags are activated by a custom
  resource (best effort; AWS accepts a tag key only after billing has seen it).
- **Bedrock:** IAM user `academorix-bedrock`, allowed `bedrock:InvokeModel` / `InvokeModelWithResponseStream` on
  `zai.glm-5` in eu-north-1, `bedrock:CallWithBearerToken` only for `LONG_TERM` keys, `ListFoundationModels` in
  eu-north-1, and an explicit deny of everything else. The owner makes the long-term API key by hand.
  **What may be sent:** eu-north-1 is outside the UAE, so GLM-5 is covered only by the owner's AI processing
  exception: no personal data of UAE academies (AI is off for UAE academies at launch); prompts without personal
  data only, until a DPIA says otherwise. **Two things the explicit deny would block:** (1) GLM-5 is a
  third-party model sold through AWS Marketplace; the account subscribes once when an admin first invokes it
  (the user is denied `aws-marketplace:*` on purpose); (2) if the model were offered only through a cross-region
  inference profile, the profile ARN and its regions would need a policy change. ADR 0001 invoked `zai.glm-5`
  on demand in eu-north-1, so the on-demand model ARN is expected to be enough; the runbook (§8) has the check.

### 9. Secrets

Three kinds, none ever in a template, output, log or file (tests):

1. **Generated by CloudFormation** (database passwords, app secret keys incl. Twenty's `APP_SECRET`, the Valkey
   AUTH token, the CI cache's read and write tokens): `GenerateSecretString`, KMS-encrypted, never output.
2. **Owner-filled** (tunnel tokens, Resend SMTP keys, the optional Slack webhook, the Docker Hub pull
   credential): created with a random placeholder; the owner overwrites the value from Infisical (runbook §4).
3. **Owner-created outside AWS** (the scan user's access key → Encore secrets via Infisical; the Bedrock API
   key → Infisical).

Containers receive secrets only through ECS `secrets` (the agent resolves ARNs at start). Where an app wants a
URL with a password in it, the container's shell builds it from those variables.

### 10. Zero manual deploys

- **One manual step:** `infra/platform/scripts/bootstrap.sh`, run once by the owner with admin credentials:
  two IAM policies, `cdk bootstrap` in me-central-1, eu-west-1 and us-east-1 with the first instead of
  AdministratorAccess, the alert email into SSM, flags for pre-existing account services, reuse of an existing
  GitHub OIDC provider, and `AcademorixInfraCi`.
  - **CloudFormation execution policy** (`bootstrap/cdk-execution-policy.json`): no access keys, passwords or
    other long-lived credentials; no IAM user but the three named ones; secret values only of our own
    `academorix/*` entries and the ECR pull-through credential (its handlers read a secret's value to resolve
    the database and cache logins, to create the pull-through rule and on any update of a secret); a new role or
    user, or a policy put on / attached to one, **only with the permissions boundary**; no other boundary and no
    removing one; **pass, re-trust (`iam:UpdateAssumeRolePolicy`) and assume (`sts:AssumeRole`) only our own
    roles** (`Academorix*`, `academorix-*`; assume also the CDK deploy and file-publishing roles), so an existing
    unbounded role such as Encore's can't be handed to a service or made to trust one of ours; no new version or
    deletion of any customer-managed policy but `academorix-bedrock-glm`; the CDK bootstrap roles can't be
    edited, re-trusted or deleted; no Organizations, account or billing changes (reads allowed).
  - **Permissions boundary** (`bootstrap/permissions-boundary.json`, `cdk.json`
    `@aws-cdk/core:permissionsBoundary`) on every role and user the stacks create, custom-resource Lambdas
    included (tested): the same denies, with secret reads limited to `academorix/*`. No role in the stacks is
    granted `sts:AssumeRole` except the CI deploy roles, to the CDK deploy and file-publishing roles (tested).
  - **What it does not do:** inside the boundary a reviewed, approved change can still give a task or Lambda
    role broad rights over this account's other resources; a role may trust an outside account or identity
    provider, and a bucket, key, secret or topic may get a resource policy that admits an outside principal
    (the boundary limits what a role can do, not who can use it) — **IAM Access Analyzer is the detective
    control** for both; a secret someone else names `academorix/…` is readable by a role granted it;
    service-linked roles sit outside any boundary by AWS design; and an existing role that uses our name
    prefixes without the boundary is a way round it until its app adopts the boundary (`bootstrap.sh` lists
    them). Review, the `/approve` step, the IAM-change alarm, Access Analyzer and the drift issue are the controls.
  - **Shared by every CDK app in the account.** The bootstrap roles are per account and region, so the video
    worker's app (`infra/video-analysis`, ADR 0045) deploys under the same execution policy: it must set the
    same boundary in its `cdk.json` and pin its CI roles to the immutable subject and its own workflow's
    `job_workflow_ref`.
- **OIDC trust.** The repository uses GitHub's immutable subject (`repo:academorix@298895523/academorix-legacy@1394036842`,
  context `githubSubPrefix`). The deploy roles trust only
  `…:environment:<staging|production>:job_workflow_ref:academorix/academorix-legacy/.github/workflows/infra-platform.yml@refs/heads/main`
  (literal), which needs the one-time sub customisation in the runbook (§3; it changes the subject for every
  workflow of the repository, so the Infisical OIDC identity and other trusts are updated first). The plan role
  also accepts the uncustomised subject.
- **`.github/workflows/infra-platform.yml`:** PRs get typecheck, template tests, a placeholder synth and a real
  `cdk diff` posted as a sticky comment (read-only plan role; it can't assume the CDK roles, read objects or
  secret values, or describe Encore's task definitions). A merge to `main` deploys the staging stacks
  automatically, then every production and account-wide stack after `approve-production` — the only human click.
  GitHub Environment required reviewers need GitHub Enterprise for this private repository, so that job calls the
  shared, free gate `.github/workflows/approve-production.yml` (an issue answered with `/approve` by a listed
  admin; `/deny` or 24 h of silence is a no). Deploy runs are grouped per commit and the nightly job never queues
  a second deploy for a commit whose approval is pending, so one commit gets one approval issue. Stacks deploy
  one by one; a failure doesn't stop the rest and the summary reports all.
  Nightly: CloudFormation drift detection on every stack (opens or updates an `infra-drift` issue) and a `cdk diff`
  of `main` against what is deployed; a difference queues a deploy (which waits for approval), an error fails
  the job and queues nothing. A failed role assumption fails the job (never a silent pass). AWS jobs run on
  GitHub-hosted runners with actions pinned to commit SHAs.
- **Services wait for their secrets and Access.** `scripts/secrets-ready.sh` checks, by metadata only, that each
  owner-filled secret has a second version; the ops apps also need the access-ready flag (§4). Until then that
  stack deploys with zero tasks. A failed AWS call fails the run; it never switches a running service off.

### 11. CI cache

`ducktors/turborepo-remote-cache` (open source) on Fargate with S3 storage through its task role; artifacts
expire after 14 days. **Pull requests can't write:** the server's static-token mode has one token class, so the
task runs it twice on the same bucket — a `READ_ONLY` server (`turbo-cache.academorix.com`, `TURBO_TOKEN_READ`)
for every job and a read-write one (`turbo-cache-write.academorix.com`, `TURBO_TOKEN_WRITE`) whose token is
released only to push jobs on `main` / `integrate/*` (runbook §10). A write to the read host is refused whatever
token it carries. Both behind one Cloudflare Tunnel. Lambda with a function URL was rejected: 6 MB request
bodies are too small for turbo artifacts.

## Consequences

Estimated monthly cost (US$, me-central-1 on-demand prices, eu-west-1 for the status stack; light pilot traffic;
check with the AWS Pricing Calculator before relying on it):

| Stack | Lean (default) | Enterprise | Main items (Lean) |
| --- | --- | --- | --- |
| Ops apps, production (data + apps) | **~260** | ~375 | Fargate ARM 3.75 vCPU / 7.5 GB ≈ 120; RDS db.t4g.medium single-AZ + 50 GB gp3 ≈ 67; NAT ≈ 42; Valkey 1× t3.micro ≈ 12 (priced as t4g.micro; t3.micro not re-priced with the CLI); logs, backups, KMS, secrets ≈ 20 |
| Ops apps, staging (off unless `OPS_APPS_STAGING=true`) | ~200 when on | ~230 | db.t4g.small single-AZ, one Valkey node, same tasks, NAT |
| Security | ~15–30 | ~15–30 | GuardDuty detector, Config items/evaluations, CloudTrail's CloudWatch copy, KMS |
| Upload scan, production | ~5–20 | ~5–20 | GuardDuty Malware Protection per GB and per object (each upload scanned twice) |
| Upload scan, staging | ~1–2 | ~1–2 | same, test volume |
| Registry | ~1 | ~1 | cached images (a few GB), the credential secret |
| Status (eu-west-1) | ~15 | ~15 | 0.25 vCPU task, public IPv4, EFS, KMS, secrets |
| CI cache | ~20–30 | ~25–40 | 0.25 vCPU task, public IPv4, S3 requests, data out to GitHub runners |
| Budgets (us-east-1) | ~0–4 | ~0–4 | budgets, custom-resource Lambda |
| Bedrock access, CI roles | 0 | 0 | IAM only (Bedrock usage has its own US$200 budget) |
| **Total (production)** | **~350** | **~480** | |

- Lean has single points of failure the owner accepted: a database or cache node failure means minutes of
  downtime for the ops apps (RDS restarts in place or restores from PITR); the product (Encore) is unaffected.
- Self-hosting means upgrades are ours: image bumps are PRs, the circuit breaker rolls back a bad one, and the
  status page watches the apps.
- The owner keeps the Cloudflare tunnels and Access policies, the OIDC subject setting and a handful of secret
  values (runbook); everything else is code.
- Tunnel tokens are bearer secrets: anyone holding one can serve the hostname. They live only in Secrets
  Manager and Infisical.

## Revival trigger

Revisit if: monthly ops cost passes US$600 (consider one Graviton host with Docker for the apps); Encore exposes
object tags or a scanning hook (drop the scan copy); a managed UAE-resident equivalent of a tool appears; the
apps need inbound traffic Cloudflare can't carry; or the turborepo cache server gains scoped static tokens (one
server instead of two).

## Addendum (30 Nov 2026): Chatwoot withdrawn

Chatwoot withdrawn, owner 29 Nov 2026; support runs on Zoho Desk (support.figentra.com).

Nothing above is rewritten; this addendum changes the decision as follows (ACA-2838, CTO ruling 30 Nov):

- **Section 2** self-hosts two tools, Twenty and GlitchTip. Chatwoot was never provisioned by Terraform or CDK
  (neither ever applied); its code, configuration, images, secret names, hosts (`support.academorix.com`,
  `support-staging.academorix.com`, `desk.figentra.com`) and status-page check are removed from `infra/`,
  `.github/` and the runbooks. The only Chatwoot items that ever existed in a cloud account are data-free
  bootstrap leftovers from 27 Nov in `academorix-staging` (a service account with only a system-managed key, an
  empty Artifact Registry repository and two IAM bindings conditioned on a Cloud SQL instance that does not
  exist); the owner removes them with `docs/runbooks/gcp-infra.md` section 13.4.
- **Sections 1 and 4**: `AcademorixOpsApps-<stage>` runs Twenty, GlitchTip and cloudflared; the tunnel publishes
  `crm.` and `errors.academorix.com` only. The Valkey database Chatwoot used (0) stays unused.
- **The cost table** loses Chatwoot's web and worker tasks and its two secrets. The current figures are in
  `docs/runbooks/uae-environment-checklist.md` (cost table (a)) and, for the Google Cloud ops root,
  `docs/runbooks/figentra-ops-cost.md`.
- **Support** is Zoho Desk at `support.figentra.com` (Zoho's own hosting, a CNAME to `desk.cs.zohohost.com`):
  an outside processor, not a self-hosted tool, so it is outside this ADR. Its sub-processor, DPIA and record of
  processing entries are ACA-2838's own work.
