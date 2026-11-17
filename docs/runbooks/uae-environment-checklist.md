# UAE environment checklist (KS account, first-time setup)

The owner's complete, first-time setup of Academorix's AWS infrastructure in the KS account
**393764321955**, UAE region **me-central-1**: the CDK stacks in `infra/platform` (CI roles, security,
upload scan, budgets, status page, Chatwoot / Twenty / GlitchTip, registry, CI cache) and the first Encore
deploys of `staging-aws` and `prod-aws`.

This page is a checklist. It reuses the commands of the existing runbooks and adds no new mechanism:

- `docs/runbooks/infra-platform.md` (sections 1 to 11): the detail behind steps 1 to 10;
- `docs/runbooks/ops-integrations-uae.md`, `docs/runbooks/glitchtip-errors.md`: what the apps use the tools for;
- `docs/runbooks/integrations-and-secrets.md`, `docs/runbooks/review-loop.md` §4: Encore secrets and the
  staging cutover;
- `docs/runbooks/ci.md` "Production approval": how `/approve` works;
- code: `infra/platform/src/*.ts`, `infra/platform/scripts/*.sh`, `.github/workflows/infra-platform.yml`,
  `.github/workflows/backend.yml`.

> **Rules**
>
> 1. **An agent never applies any of this.** You run every step yourself, with the KS admin profile
>    `ks-admin`. Agents write and review the code; they never run `cdk`, `aws`, `encore secret set` or a
>    sync script against this account, and never comment on a `production-approval` issue.
> 2. **All personal data stays in the UAE (me-central-1).** Every database, cache, bucket and log with
>    personal data is created in me-central-1. AI processing in the EU or the US is an allowed exception;
>    storage stays in the UAE. What sits or travels outside me-central-1, on purpose:
>    - the status page in eu-west-1 (check results and its own VPC flow logs, no personal data), so it
>      survives a UAE outage;
>    - the budgets in us-east-1 (AWS Budgets lives there); they hold the alert email address as their
>      subscriber;
>    - Encore's public `brand-assets` bucket is served through CloudFront's global edge (academy logos only;
>      the bucket itself is in me-central-1);
>    - Encore Cloud's own traces and logs of `staging-aws` / `prod-aws`: where Encore stores them is not
>      stated in the repository. **Confirm it in Encore before production data moves to `prod-aws`.**
> 3. **No secret values anywhere.** Values live in Infisical first. The repository's sync scripts copy them
>    to AWS or Encore through stdin, never printed. This page names secrets; it never shows a value. Never
>    type a value into `aws secretsmanager put-secret-value` or `encore secret set` by hand.
> 4. **Production is reached only through the GitHub production approval.** Every production deploy runs in
>    the GitHub Environment `production` and waits for your `/approve` on the issue
>    "Approve production: `<workflow>` `<sha>` `<what>`" (`approve-production.yml`; GitHub's own required
>    reviewers need Enterprise on this private repository). Two exceptions, both yours:
>    - the one-time bootstrap of the CI roles in step 2 (ADR 0044 §10): before it, no CI role exists to
>      deploy through the gate;
>    - right-sizing `prod-aws` on Encore's Infrastructure page (step 12): a production change you make in the
>      Encore dashboard, outside the gate.

Every AWS command on this page starts with
`AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy`. Run commands from the repository root, on an
up-to-date `main` (see step 1).

## Monthly cost

All prices are on-demand list prices read on 17 Nov 2026 with the AWS Price List API, in me-central-1
unless the row says otherwise (status page: eu-west-1). A month is 730 hours. **(A)** marks a usage figure
that is an assumption for light pilot traffic; every other quantity comes from the code. Prices exclude VAT
and any credits.

How the prices were read (read-only, public prices; the `figentra` profile is fine for this):

```bash
AWS_PROFILE=figentra AWS_STS_REGIONAL_ENDPOINTS=legacy aws pricing get-products --region us-east-1 \
  --service-code AmazonRDS \
  --filters Type=TERM_MATCH,Field=regionCode,Value=me-central-1 \
            Type=TERM_MATCH,Field=instanceType,Value=db.t4g.medium \
            Type=TERM_MATCH,Field=databaseEngine,Value=PostgreSQL \
            Type=TERM_MATCH,Field=deploymentOption,Value=Single-AZ
```

Service codes used: `AmazonECS` (Fargate), `AmazonRDS`, `AmazonElastiCache` (filter `instanceType`),
`AmazonEC2` (filter `productFamily=NAT Gateway`), `AmazonVPC` (public IPv4), `AWSELB`
(`productFamily=Load Balancer-Application`), `awskms`, `AWSSecretsManager`, `AmazonCloudWatch`, `AmazonS3`,
`AmazonGuardDuty`, `AWSConfig`, `AWSCloudTrail`, `AmazonECR`, `AWSQueueService`, `AmazonEFS`, `AWSBudgets`,
`AWSDataTransfer`. Each row's unit price is the `pricePerUnit.USD` of the matching usage type
(for example `MEC1-Fargate-ARM-vCPU-Hours:perCPU`).

### (a) The full setup with the tools running

What the stacks create in the lean profile (`src/config.ts`, the default), with the production ops apps on
(`INFRA_OPS_PRODUCTION=true`), the status page and CI cache running, staging ops apps off
(`OPS_APPS_STAGING` unset) and `AcademorixBedrockAccess` off (`INFRA_BEDROCK` unset).

**Ops apps, production** (`AcademorixOpsData-production`, `AcademorixOpsApps-production`)

| Resource | Unit price (US$) | Hours / quantity | Month (US$) |
| --- | --- | --- | --- |
| Fargate ARM vCPU: chatwoot-web 1, chatwoot-worker 0.5, twenty-server 1, twenty-worker 0.5, glitchtip-web 0.5, cloudflared 0.25 = 3.75 vCPU | 0.04208 per vCPU-hour | 2,737.5 vCPU-h | 115.19 |
| Fargate ARM memory: 2 + 1 + 2 + 1 + 1 + 0.5 = 7.5 GB | 0.00464 per GB-hour | 5,475 GB-h | 25.40 |
| RDS PostgreSQL `db.t4g.medium`, Single-AZ | 0.076 per hour | 730 h | 55.48 |
| RDS gp3 storage, 50 GB | 0.14 per GB-month | 50 GB | 7.00 |
| RDS and AWS Backup storage above the free allowance | 0.1045 per GB-month | 20 GB (A) | 2.09 |
| ElastiCache Valkey `cache.t3.micro`, 1 node | 0.01584 per hour | 730 h | 11.56 |
| NAT gateway, 1 | 0.0528 per hour | 730 h | 38.54 |
| NAT data processed | 0.0528 per GB | 20 GB (A) | 1.06 |
| Public IPv4 (the NAT gateway's address) | 0.005 per hour | 730 h | 3.65 |
| KMS keys (`academorix-ops-production`, `academorix-ops-apps-production`) | 1.00 per key | 2 | 2.00 |
| Secrets Manager entries (`academorix/ops/production/*`) | 0.40 per secret | 11 | 4.40 |
| CloudWatch Logs ingest (apps, VPC flow logs, RDS logs) | 0.63 per GB | 5 GB (A) | 3.15 |
| CloudWatch Logs storage | 0.033 per GB-month | 10 GB (A) | 0.33 |
| CloudWatch alarms (DbCpuHigh, DbStorageLow, DbMemoryLow, CacheMemoryHigh) | 0.10 per alarm | 4 | 0.40 |
| S3 attachment buckets and access logs | 0.025 per GB-month | 5 GB (A) | 0.13 |
| Route 53 private hosted zone (the Cloud Map namespace `ops-production.internal`) | 0.50 per zone | 1 | 0.50 |
| **Subtotal** | | | **270.89** |

With the ops services at zero tasks (before steps 9 and 10, or with `run=false`) the same two stacks cost
**130.29** a month: everything above except the two Fargate rows.

**Security baseline** (`AcademorixSecurity`)

| Resource | Unit price (US$) | Hours / quantity | Month (US$) |
| --- | --- | --- | --- |
| KMS key `academorix-security` | 1.00 per key | 1 | 1.00 |
| GuardDuty: CloudTrail management events analysed | 0.000005 per event | 300,000 (A) | 1.50 |
| GuardDuty: VPC flow and DNS logs analysed | 1.25 per GB (first 500 GB) | 5 GB (A) | 6.25 |
| CloudTrail copy in CloudWatch Logs (`/academorix/cloudtrail`) | 0.63 per GB | 1 GB (A) | 0.63 |
| AWS Config items, daily recording of 5 resource types | 0.012 per item | 600 (A) | 7.20 |
| AWS Config rule evaluations (9 managed rules) | 0.001 per evaluation | 3,000 (A) | 3.00 |
| CloudWatch alarms (5 CIS-style alarms) | 0.10 per alarm | 5 | 0.50 |
| IAM Access Analyzer (account analyzer), SNS email, the trail's first copy | free | | 0.00 |
| **Subtotal** | | | **20.08** |

**Upload scan, staging and production** (`AcademorixUploadScan-staging`, `AcademorixUploadScan-production`)

| Resource | Unit price (US$) | Hours / quantity | Month (US$) |
| --- | --- | --- | --- |
| GuardDuty Malware Protection for S3, objects above the first 1,000 a month (each upload is scanned twice: the `care-files` original and the scan copy) | 0.000242 per object | 3,000 (A) | 0.73 |
| GuardDuty Malware Protection for S3, data above the first 1 GB | 0.1005 per GB | 3 GB (A) | 0.30 |
| Scan-staging buckets (one-day lifecycle), IAM users, SSM parameters | about 0 | | 0.00 |
| **Subtotal** | | | **1.03** |

The free 1,000 objects and 1 GB a month last for the account's first 12 months of GuardDuty Malware Protection
only. After that the same usage costs 4,000 × 0.000242 + 4 GB × 0.1005 = **1.37** a month.

**Registry** (`AcademorixRegistry`)

| Resource | Unit price (US$) | Hours / quantity | Month (US$) |
| --- | --- | --- | --- |
| Secrets Manager `ecr-pullthroughcache/docker-hub` | 0.40 per secret | 1 | 0.40 |
| ECR storage of cached images | 0.10 per GB-month | 4 GB (A) | 0.40 |
| **Subtotal** | | | **0.80** |

**CI cache** (`AcademorixCiCache`)

| Resource | Unit price (US$) | Hours / quantity | Month (US$) |
| --- | --- | --- | --- |
| Fargate ARM vCPU, 0.25 (lean) | 0.04208 per vCPU-hour | 182.5 vCPU-h | 7.68 |
| Fargate ARM memory, 0.5 GB | 0.00464 per GB-hour | 365 GB-h | 1.69 |
| Public IPv4 (the task's outbound address) | 0.005 per hour | 730 h | 3.65 |
| KMS key `academorix-ci-cache` | 1.00 per key | 1 | 1.00 |
| Secrets Manager (tunnel token, read token, write token) | 0.40 per secret | 3 | 1.20 |
| S3 artifacts (14-day expiry) | 0.025 per GB-month | 20 GB (A) | 0.50 |
| S3 PUT requests | 0.0055 per 1,000 | 100,000 (A) | 0.55 |
| S3 GET requests | 0.0044 per 10,000 | 500,000 (A) | 0.22 |
| Data out to GitHub runners | 0.11 per GB | 50 GB (A) | 5.50 |
| CloudWatch Logs ingest | 0.63 per GB | 0.5 GB (A) | 0.32 |
| **Subtotal** | | | **22.31** |

**Status page** (`AcademorixStatus`, eu-west-1)

| Resource | Unit price (US$) | Hours / quantity | Month (US$) |
| --- | --- | --- | --- |
| Fargate ARM vCPU, 0.25 | 0.03238 per vCPU-hour | 182.5 vCPU-h | 5.91 |
| Fargate ARM memory, 0.5 GB | 0.00356 per GB-hour | 365 GB-h | 1.30 |
| Public IPv4 (the task's outbound address) | 0.005 per hour | 730 h | 3.65 |
| KMS key `academorix-status` | 1.00 per key | 1 | 1.00 |
| Secrets Manager (`academorix/status/*`) | 0.40 per secret | 3 | 1.20 |
| EFS standard (Gatus history) | 0.33 per GB-month | 0.1 GB (A) | 0.03 |
| CloudWatch Logs ingest | 0.57 per GB | 0.5 GB (A) | 0.29 |
| **Subtotal** | | | **13.38** |

**Budgets, Bedrock user, CI roles** (`AcademorixBudgets` in us-east-1, `AcademorixBedrockAccess`,
`AcademorixInfraCi`): 8 budgets without actions are free (AWS Budgets charges only action-enabled budgets
after 62 budget-days); IAM is free. **0.00**.

| (a) Total | Month (US$) |
| --- | --- |
| Ops apps, production | 270.89 |
| Security | 20.08 |
| Upload scan | 1.03 |
| Registry | 0.80 |
| CI cache | 22.31 |
| Status page | 13.38 |
| Budgets, Bedrock user, CI roles | 0.00 |
| **Total with the tools running** | **about 328** |

Not in the total: AWS Free Tier credits (for example 100 GB a month of free data out across regions, which
would cover the CI cache's data-out row); GuardDuty extra protection plans if AWS switches them on for a new
detector (RDS login monitoring would add about 1.03 per database vCPU a month after its free trial);
Bedrock model usage (its own budget, US$200); the staging ops apps (`OPS_APPS_STAGING=true`, about
US$200 more, ADR 0044).

### (b) What starts with the first Encore deploys of `staging-aws` and `prod-aws`

**Where these figures come from.** The repository does not document what Encore creates in AWS (ADR 0044
only says "Encore provisions its own AWS resources"). So the inventory below comes from two places:

- **Encore's public documentation**, read on 17 Nov 2026 through the Encore docs tool:
  `https://encore.dev/docs/platform/infrastructure/aws` (per environment: one VPC over two AZs with an
  Application Load Balancer, an Internet gateway and a NAT gateway; one RDS PostgreSQL server for all the
  app's databases, default `db.m5.large`, Multi-AZ, 10 GiB gp2, 7-day backups; ElastiCache "starts with
  `cache.m6g.large`" with Multi-AZ replication; SNS + SQS for Pub/Sub; S3; ECR; Secrets Manager; Fargate or
  EKS) and `https://encore.dev/docs/platform/infrastructure/kubernetes` ("Encore gives each service
  container a request of 1 vCPU and 2 GiB").
- **The app's own declarations in `services/`** (counted on this branch): 41 `SQLDatabase` declarations (one
  server, one logical database each), 2 cache clusters (`academorix`, `academorix-strict`), 3 buckets
  (`care-files`, `account-exports`, `brand-assets`), 264 Pub/Sub subscriptions, 86 `secret("…")` names,
  89 cron jobs (no infrastructure: Encore calls them).

Two facts change the default prices in the UAE:

- `cache.m6g.large` has **no ElastiCache node price in me-central-1** (the Price List shows only a
  `SyncDurability` row for it). The rows below assume Encore uses `cache.m7g.large` (Redis OSS,
  US$0.1912 an hour) instead. (A)
- Each environment is a separate copy: its own VPC, NAT, load balancer, database server and caches.

Per environment, **at Encore's documented defaults**:

| Resource | Unit price (US$) | Hours / quantity | Month (US$) |
| --- | --- | --- | --- |
| RDS PostgreSQL `db.m5.large`, Multi-AZ (Encore default) | 0.434 per hour | 730 h | 316.82 |
| RDS gp2 storage, Multi-AZ, 10 GB (default) | 0.2783 per GB-month | 10 GB | 2.78 |
| ElastiCache: 2 cache clusters × primary + replica = 4 nodes, `cache.m7g.large` Redis (A: replacement for `m6g.large`; one replica each) | 0.1912 per node-hour | 2,920 node-h | 558.30 |
| Fargate x86 vCPU: one task of 1 vCPU (A: x86, all services in one process, one task) | 0.0526 per vCPU-hour | 730 h | 38.40 |
| Fargate x86 memory: 2 GB (A: x86) | 0.0058 per GB-hour | 1,460 GB-h | 8.47 |
| Application Load Balancer | 0.028224 per hour | 730 h | 20.60 |
| ALB capacity units | 0.00896 per LCU-hour | 0.5 LCU average (A) | 3.27 |
| Public IPv4: ALB in 2 AZs (A: two addresses) + NAT | 0.005 per hour | 3 × 730 h | 10.95 |
| NAT gateway, 1 (A: the docs say "a NAT Gateway") | 0.0528 per hour | 730 h | 38.54 |
| NAT data processed | 0.0528 per GB | 20 GB (A) | 1.06 |
| SQS receive calls: 264 subscriptions long-polling (20 s), about 3 calls a minute each (A) | 0.44 per million | 34.7 million | 15.26 |
| Secrets Manager: one entry per declared secret (A) | 0.40 per secret | 86 | 34.40 |
| CloudWatch Logs ingest | 0.63 per GB | 5 GB (A) | 3.15 |
| ECR storage (app images) | 0.10 per GB-month | 2 GB (A) | 0.20 |
| Route 53 private hosted zone (service discovery) | 0.50 per zone | 1 (A) | 0.50 |
| CloudFront for the public `brand-assets` bucket: data out 0.11 per GB, HTTPS requests 0.012 per 10,000 | | 5 GB and 500,000 requests (A) | 1.15 |
| **Per environment, Encore defaults** | | | **1,053.86** |

Per environment, **right-sized** on the environment's Infrastructure page in the Encore dashboard (Encore's
docs say the instance class and Multi-AZ can be changed there): `db.t4g.medium` Single-AZ, one
`cache.t3.micro` Redis node per cache cluster, everything else as above.

| Resource | Unit price (US$) | Hours / quantity | Month (US$) |
| --- | --- | --- | --- |
| RDS PostgreSQL `db.t4g.medium`, Single-AZ | 0.076 per hour | 730 h | 55.48 |
| RDS gp2 storage, 10 GB | 0.1397 per GB-month | 10 GB | 1.40 |
| ElastiCache `cache.t3.micro` Redis, 2 nodes (one per cache cluster) | 0.0198 per node-hour | 1,460 node-h | 28.91 |
| Fargate, load balancer, public IPv4, NAT, SQS, secrets, logs, ECR, Route 53, CloudFront (the same rows as above) | | | 175.95 |
| **Per environment, right-sized** | | | **261.74** |

| (b) Total, both environments | Month (US$) |
| --- | --- |
| `staging-aws` + `prod-aws` at Encore's defaults | **about 2,108** |
| `staging-aws` + `prod-aws` right-sized as above | **about 523** |

Biggest items at the defaults: the four ElastiCache nodes per environment (558), the Multi-AZ `db.m5.large`
(317) and the NAT gateways (about 39 each plus addresses). Right-sizing the database and caches is the
single largest saving: decide it before or right after the first deploy (step 12).

### The earlier estimate, checked

- **"About US$334 a month with the tools running": confirmed, about US$328.** The difference is in the
  assumed usage rows (A), not the fixed prices. ADR 0044's table (about US$350) and this page agree within
  the pilot assumptions.
- **"About US$127 at the first deploy": not right for Encore.** US$127 is the runbook's figure for the
  production ops stacks with **zero tasks** (`infra-platform.md` §3, "about US$127 a month idle"; read
  today: 130.29). It is not what Encore starts. The first Encore deploys of `staging-aws` and `prod-aws`
  add about **US$523 a month** if you right-size the database and caches, and about **US$2,108** at
  Encore's defaults, because each environment gets its own Multi-AZ database server, replicated caches,
  load balancer and NAT gateway.

## Overview and run order

| Step | What | Where | Time | Run after |
| --- | --- | --- | --- | --- |
| 1 | Tools, account and region check | your Mac | 10 min | — |
| 2 | CDK bootstrap with the permissions boundary | your Mac | 15 min | 1 |
| 3 | CI sign-in roles (GitHub OIDC) | Infisical, your Mac | 15 min | 2 |
| 4 | Security baseline and alerts (the first CI deploy) | your Mac, GitHub | 45 min + your `/approve` | 3 |
| 5 | Upload virus scan | your Mac, AWS console, Infisical | 20 min | 4 |
| 6 | Budgets | your Mac | 5 min | 4 |
| 7 | Status page | your Mac | 10 min | 4 (runs only after 9 and 10) |
| 8.1, 8.2 | Ops database, then the Chatwoot, Twenty and GlitchTip apps | your Mac, GitHub | 60 min + your `/approve` | 4 |
| 8.3 | First logins | browser, your Mac | 30 min | **10** |
| 9 | Secrets: Infisical → AWS | Infisical, your Mac | 20 min | 4 |
| 10 | Cloudflare tunnels and Access, then the access-ready flag | Cloudflare, your Mac, GitHub | 45 min + your `/approve` | 9 |
| 11 | GitHub Environments and variables for the Encore deploys | GitHub | 15 min | — |
| 12 | First Encore deploy of `staging-aws`, then `prod-aws` | Infisical, your Mac, GitHub, Encore | 2 h + your `/approve` | 5, 9, 11 |
| 13 | Final checks | your Mac, browser | 20 min | all |
| 14 | End-to-end proof of the whole chain | your Mac, GitHub, browser | 90 min | 13 |
| 15 | Pause until launch, and resume | your Mac, GitHub, Encore | 30 min each way | 14 |

The stacks for the status page and the ops apps are created in steps 4 and 8 **with zero running tasks**.
They start only after their secrets are filled (step 9), their tunnels exist (step 10) and, for the ops apps,
Cloudflare Access protects them (step 10). That is why the first logins (8.3) come after step 10.

## Step 1. Tools, account and region check

Time: 10 minutes · Profile: `ks-admin` · Region: me-central-1

```bash
git status --short --untracked-files=no
git switch main && git pull --ff-only
git ls-tree --name-only HEAD infra/platform/scripts/bootstrap.sh .github/workflows/infra-platform.yml
node --version; jq --version; aws --version; pnpm --version; gh auth status; infisical --version; encore version; session-manager-plugin --version
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws sts get-caller-identity --query Account --output text
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws account get-region-opt-status --region-name me-central-1 --query RegionOptStatus --output text
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws s3api list-buckets --query "Buckets[?starts_with(Name, 'academorix-scan-')].Name" --output text
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws iam list-users --query "Users[?starts_with(UserName, 'academorix-')].UserName" --output text
```

**What you should see**

- `git status` prints nothing: no local changes to tracked files.
- `git ls-tree` prints both paths: the infrastructure code and its workflow are on `main`.
- `node --version` prints `v24.x` (the version CI uses); `jq --version` prints a version (the scripts need it).
- Each other tool prints a version; `gh auth status` shows you signed in with admin rights on
  `academorix/academorix-legacy`.
- `393764321955`, then `ENABLED` or `ENABLED_BY_DEFAULT`.
- The bucket list is empty. The user list shows none of `academorix-files-scanner-staging-aws`,
  `academorix-files-scanner-prod-aws` or `academorix-bedrock` (other `academorix-*` users, such as an SES user,
  are fine).

**If it fails**

- `git status` lists changed files (the main checkout has local changes, for example to `pnpm-lock.yaml`):
  set those changes aside (`git stash`) or ask, before you switch or pull. Don't run the steps on a changed tree.
- `git ls-tree` prints nothing: the infrastructure code is not on `main` yet (see Gaps, G1). Stop here; the
  deploy roles only trust `infra-platform.yml` on `main`.
- A tool is missing or `node` is not `v24.x`: install it (`brew install node@24 jq awscli gh infisical`,
  `brew install --cask session-manager-plugin`, the Encore CLI from encore.dev, `pnpm` as the repository's
  `packageManager`).
- Another account number: your `ks-admin` profile points at the wrong account. Fix `~/.aws/config`.
- `DISABLED`: AWS console → account menu (top right) → **Account** → **AWS Regions** → **Middle East (UAE)** →
  **Enable**. Wait until it shows *Enabled*, then run the block again.
- A leftover bucket or user is listed: remove it as `infra-platform.md` §1.4 says (empty and delete the
  bucket, remove its GuardDuty Malware Protection, delete the user's access keys and the user). Otherwise the
  first deploy stops with "already exists".

## Step 2. CDK bootstrap with the repository's permissions boundary

Time: 15 minutes · Profile: `ks-admin` · Region: me-central-1 (the script also bootstraps CDK in eu-west-1
and us-east-1 for the status page and the budgets; no data goes there)

Replace `<the address for infra alerts>` with the real address before running (it is not a secret).

```bash
pnpm install
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy AWS_REGION=me-central-1 \
  ALERT_EMAIL=<the address for infra alerts> bash infra/platform/scripts/bootstrap.sh
```

`infra/platform/scripts/bootstrap.sh` checks the account and region, creates the IAM policies
`academorix-cdk-boundary` (`infra/platform/bootstrap/permissions-boundary.json`) and `academorix-cdk-execution`
(`infra/platform/bootstrap/cdk-execution-policy.json`), runs `cdk bootstrap` in the three regions with the
second one instead of AdministratorAccess, writes the alert email to SSM `/academorix/infra/alert-email`,
records account-wide services that already exist, and finally deploys `AcademorixInfraCi` (the CI roles,
step 3). It is safe to run again and prints no secret.

**What you should see**

- `== IAM policy academorix-cdk-boundary`, `== IAM policy academorix-cdk-execution`.
- `== cdk bootstrap me-central-1`, then `eu-west-1`, then `us-east-1`, each ending without an error.
- `== roles named Academorix* / academorix-* without the boundary` followed by `none`.
- `== account-wide services that already exist`: nothing, or a line per GuardDuty detector, Access Analyzer,
  Config recorder or multi-region trail that already existed (the security stack will not create a second).
- Possibly `== reusing the existing GitHub OIDC provider …` (the video worker made one).
- `== OIDC subject includes job_workflow_ref: ok` (the repository's subject is already customised; step 3
  checks it).
- `== deploy AcademorixInfraCi`: CDK lists the IAM changes and asks for `y`. Read them (three roles named
  `academorix-infra-*`, all with the boundary) and answer `y`. The script ends with
  `Done. CI now deploys everything else`.

**If it fails**

- `These credentials are for account …`: the wrong profile; back to step 1.
- `Enable me-central-1 first`: step 1, region.
- `!! … role(s) above use our name prefixes without the boundary`: another CDK app's roles (today the video
  worker, `infra/video-analysis`). It does not stop this setup, but that app must set
  `"@aws-cdk/core:permissionsBoundary": { "name": "academorix-cdk-boundary" }` and redeploy
  (`infra-platform.md` §2). Ask for that change; don't edit the roles by hand.
- `cdk bootstrap` or `cdk deploy` stops with a CloudFormation error: copy the error (it holds no secret) and
  send it. Running the script again is safe.

## Step 3. CI sign-in roles (GitHub OIDC)

Time: 15 minutes · Profile: `ks-admin` (the last line only) · Region: me-central-1

The repository's OIDC subject is **already customised**: `use_default` false, the immutable subject, and the
keys `repo`, `context` and `job_workflow_ref`, prefix `repo:academorix@298895523/academorix-legacy@1394036842`.
So the `PUT` of `infra-platform.md` §3 would change nothing; this step only checks.

**Infisical must already accept that subject. Check it now** (the CI vault signs in with the same token):

1. <https://eu.infisical.com> → your organization → **Access Control** → **Identities**.
2. Open the identity behind the repository variable `INFISICAL_IDENTITY_ID` → **Authentication** →
   **OIDC Auth**.
3. **Subject** must match the new form: the pattern
   `repo:academorix@298895523/academorix-legacy@1394036842:*`, or a bound claim
   (`repository` = `academorix/academorix-legacy`). If it is an exact old-style subject such as
   `…:ref:refs/heads/main`, **Edit** → set the pattern → **Save**.
4. Any other AWS role trusting this repository (the video worker's `academorix-video-ci-*`) must also use the
   immutable prefix and pin its own workflow (`infra-platform.md` §3, item 2). Ask for that change now.

**Then the checks:**

```bash
gh api repos/academorix/academorix-legacy/actions/oidc/customization/sub
gh api repos/academorix/academorix-legacy/environments --jq '.environments[].name'
gh variable get PRODUCTION_APPROVERS --repo academorix/academorix-legacy
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws iam list-roles --query "Roles[?starts_with(RoleName, 'academorix-infra-')].RoleName" --output text
```

**What you should see**

- The first command lists `repo`, `context` and `job_workflow_ref` with `use_default: false`. If it shows a
  subject prefix, it must be exactly `repo:academorix@298895523/academorix-legacy@1394036842`, the
  `DEFAULT_GITHUB_SUB_PREFIX` the roles trust (`infra/platform/src/config.ts`).
- The environments include `staging` and `production` (the infra workflow deploys in them).
- `PRODUCTION_APPROVERS` holds your GitHub login. Without it production never deploys.
- `academorix-infra-plan`, `academorix-infra-deploy-staging`, `academorix-infra-deploy-production`.

Deploy jobs then sign in with a subject like
`repo:academorix@298895523/academorix-legacy@1394036842:environment:production:job_workflow_ref:academorix/academorix-legacy/.github/workflows/infra-platform.yml@refs/heads/main`.
`infra/platform/scripts/oidc-subject.sh` runs inside CI only: every AWS job prints its claims in the step
"OIDC subject", so a mismatch shows at once. You don't run it.

**If it fails**

- The keys differ or `use_default` is `true`: run the `PUT` in `infra-platform.md` §3 (after the Infisical
  check above).
- The subject prefix differs (owner or repository id changed): stop. The roles trust these ids; this needs a
  code change of `DEFAULT_GITHUB_SUB_PREFIX` and a new run of step 2.
- A CI run that reads the vault fails after the change: the Infisical subject in part one still names the old
  exact subject. Fix it there.
- `staging` or `production` missing: create them in step 11 first (GitHub → **Settings** → **Environments**
  → **New environment**).
- `PRODUCTION_APPROVERS` not found: GitHub → **Settings** → **Secrets and variables** → **Actions** →
  **Variables** → **New repository variable** → name `PRODUCTION_APPROVERS`, value your login → **Add variable**.

## Step 4. Security baseline and alerts (the first CI deploy)

Time: 45 minutes plus your `/approve` · Profile: `ks-admin` · Region: me-central-1

Nobody deploys stacks by hand: this step starts the `infra-platform` workflow, which deploys every default
stack. Before it runs, tell upload-scan discovery that `prod-aws` has no buckets yet, or the run fails
(`scripts/discover-encore-buckets.sh` refuses an unscanned production bucket).

Before you start: the CI role fix (`fix(infra-platform): let the CI roles read the Docker Hub credential's
metadata`) must be on `main` and deployed by step 2's bootstrap. Without it every job stops in
`ci-context.sh` (Gaps, G22).

Any `infra-platform` run that the merge to `main` started has failed (no CI roles, no pin yet). Ignore it and
start a new one with the block below.

**A. Start**

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ssm put-parameter --region me-central-1 \
  --name /academorix/infra/production/encore-upload-buckets --type String --value none --overwrite
gh workflow run infra-platform.yml --repo academorix/academorix-legacy --ref main -f action=deploy
gh run list --repo academorix/academorix-legacy --workflow infra-platform.yml --limit 3
```

When the issue "Approve production: infra-platform `<sha>` …" opens, read it and comment exactly `/approve`.

**B. After the run is green**

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws cloudformation describe-stacks --region me-central-1 \
  --stack-name AcademorixSecurity --query 'Stacks[0].StackStatus' --output text
```

**What you should see**

- Jobs `test`, then `deploy staging` (`AcademorixUploadScan-staging`), then `approve production` opens an issue
  labelled `production-approval`, assigned to you.
- After your `/approve`, `deploy production` deploys, in order: `AcademorixInfraCi`, `AcademorixSecurity`,
  `AcademorixBudgets`, `AcademorixRegistry`, `AcademorixUploadScan-production`, `AcademorixStatus`,
  `AcademorixCiCache`. The run summary lists each one as *deployed*. The ops stacks and
  `AcademorixBedrockAccess` are left out (step 8; the pilot has no Bedrock user).
- The last command prints `CREATE_COMPLETE`.
- An email "AWS Notification - Subscription Confirmation" for `academorix-infra-alerts`: click
  **Confirm subscription**. All alerts (root use, console login without MFA, IAM changes, GuardDuty findings,
  malware found, Config non-compliance, budgets, database alarms) come to this address.

**If it fails**

- "Configure AWS credentials" fails: step 3. Compare the job's "OIDC subject" output with the roles' trust.
- `::error::secrets-ready: ecr-pullthroughcache/docker-hub … AccessDenied`: stop, the CI role fix must land
  first (Gaps, G22). Then run step 2 again (it redeploys `AcademorixInfraCi`) and start a new run.
- "no Encore prod-aws bucket for 'care-files'": the SSM pin is missing or misspelled; run the first command
  again.
- A stack says "already exists": a leftover from step 1.
- A GuardDuty detector, Access Analyzer, Config recorder or trail conflict: run step 2 again (it records the
  existing one in `/academorix/infra/security/<flag>`), then re-run the workflow.
- `approve production` fails: `/deny`, no answer in 24 hours, or `PRODUCTION_APPROVERS` empty. Re-run the
  workflow to ask again.
- One stack failed: the others still deploy; the summary names the failed one. Send its error.

## Step 5. Upload virus scan

Time: 20 minutes for staging, the same for production in step 12 · Profile: `ks-admin` · Region: me-central-1

`AcademorixUploadScan-<stage>` holds the scan-staging bucket `academorix-scan-<staging|prod>-aws`, GuardDuty
Malware Protection on it and on Encore's `care-files` bucket (once Encore has made it), the threat alert, and
the IAM user `academorix-files-scanner-<staging|prod>-aws` without a key. You make the key and give it to Encore.

1. AWS console → **IAM** → **Users** → `academorix-files-scanner-staging-aws` → **Security credentials** →
   **Create access key** → *Application running outside AWS* → **Create access key** → copy both values once.
2. <https://eu.infisical.com> → project **academorix-legacy** → environment **Staging** → folder
   `/services/backend` → set `ScanAwsAccessKeyId` and `ScanAwsSecretAccessKey`.
3. Run:

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws cloudformation describe-stacks --region me-central-1 \
  --stack-name AcademorixUploadScan-staging --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output text
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws cloudformation describe-stacks --region me-central-1 \
  --stack-name AcademorixUploadScan-production --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output text
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ssm get-parameter --region me-central-1 \
  --name /academorix/infra/staging/protected-upload-buckets --query Parameter.Value --output text
bash tools/scripts/secrets/sync-to-encore.sh staging env=staging-aws ScanAwsAccessKeyId ScanAwsSecretAccessKey
```

**What you should see**

- `ScanStagingBucket academorix-scan-staging-aws`, `ScanUserName academorix-files-scanner-staging-aws`,
  `ProtectedEncoreBuckets none`; the same with `prod` for production.
- `none-discovered` until Encore has made `staging-aws`'s `care-files` bucket (step 12). The next
  `infra-platform` run after that finds it and protects it.
- The sync names the two secrets it set for `staging-aws`, without values.

Production: the same with `academorix-files-scanner-prod-aws`, Infisical **Production**, and
`bash tools/scripts/secrets/sync-to-encore.sh prod env=prod-aws ScanAwsAccessKeyId ScanAwsSecretAccessKey`
(in step 12, before the `prod-aws` deploy). Rotate the keys every 90 days (`infra-platform.md` §7).

**If it fails**

- `Stack … does not exist`: step 4 did not finish. Look at its run summary.
- The sync says `encore CLI not found` or asks you to sign in: install the Encore CLI and run `encore auth login`.
- The sync says the app has no id: run it from the repository root of an up-to-date `main`.

## Step 6. Budgets

Time: 5 minutes · Profile: `ks-admin` · Region: us-east-1 (AWS Budgets lives there; it holds no data)

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws budgets describe-budgets --region us-east-1 \
  --account-id 393764321955 --query 'Budgets[].[BudgetName,BudgetLimit.Amount]' --output text
```

**What you should see** (the defaults in `infra/platform/src/config.ts`, US$ a month):
`academorix-account 1500`, `academorix-ops-apps 600`, `academorix-security 60`, `academorix-upload-scan 40`,
`academorix-status 40`, `academorix-ci-cache 40`, `academorix-video-worker 150`, `academorix-bedrock 200`.
Each emails the alert address at 50, 80 and 100% of actual spend and at 100% of the forecast.

Note: the account budget (1,500) is below the Encore defaults in cost (b) plus cost (a). Right-size Encore in
step 12, or ask for a higher `budget.account` in code.

**If it fails**

- A component budget reads US$0 for a day: the `component` tag is not yet active for cost allocation. AWS
  console → **Billing and Cost Management** → **Cost allocation tags** → tick `component`, `env`, `app` →
  **Activate** (the stack also tries this itself once AWS has seen the tags).
- No budgets listed: `AcademorixBudgets` failed in step 4; read that run's summary.

## Step 7. Status page

Time: 10 minutes · Profile: `ks-admin` · Region: **eu-west-1** (on purpose: it must report when the UAE
region is down; it stores check results only, no personal data)

`AcademorixStatus` was created in step 4: one Fargate task with Gatus (`infra/platform/config/gatus.yaml`),
its config writer and `cloudflared`, check history on EFS. It runs only once `STATUS_TUNNEL_TOKEN` and
`STATUS_SMTP_PASSWORD` are filled (steps 9 and 10). Run this check now, and again after step 10.

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws cloudformation describe-stacks --region eu-west-1 \
  --stack-name AcademorixStatus --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output text
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ecs describe-services --region eu-west-1 \
  --cluster academorix-status --services gatus --query 'services[0].[desiredCount,runningCount]' --output text
curl -sS -o /dev/null -w '%{http_code}\n' https://status.academorix.com
```

**What you should see**

- `StatusUrl https://status.academorix.com` and `TunnelOrigin http://localhost:8080`.
- Now: `0 0` and no answer from the URL (no tunnel yet). After step 10: `1 1` and `200`; the page lists the API,
  the apps, Support, CRM, Errors and DNS checks.
- Gatus emails the alert address after 3 failed checks in a row; Slack too if `STATUS_SLACK_WEBHOOK_URL` is set.

**If it fails**

- Still `0 0` after step 10: one of the two secrets is still the placeholder. Run step 9's sync again, then
  **Actions** → *infra-platform* → **Run workflow** → `deploy` and approve.
- `1 0` or tasks restarting: AWS console → **eu-west-1** → **ECS** → cluster `academorix-status` → service
  `gatus` → **Logs**. Send the error.

## Step 8. Ops apps: database, then Chatwoot, Twenty and GlitchTip, then first logins

The production ops apps are off by default. They cost about US$130 a month idle and about US$270 running
(cost table (a)).

### 8.1 The ops database (`AcademorixOpsData-production`)

Time: 60 minutes (the database takes about 20) plus your `/approve` · Profile: `ks-admin` · Region: me-central-1

The repository variable `INFRA_OPS_PRODUCTION=true` keeps the two ops stacks in every later deploy; a one-off
`ops=true` input is not sticky.

```bash
gh variable set INFRA_OPS_PRODUCTION --repo academorix/academorix-legacy --body true
gh workflow run infra-platform.yml --repo academorix/academorix-legacy --ref main -f action=deploy -f ops=true
# When the "Approve production: infra-platform …" issue opens, read it and comment exactly: /approve
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds describe-db-instances --region me-central-1 \
  --db-instance-identifier academorix-ops-production \
  --query 'DBInstances[0].[DBInstanceStatus,DBInstanceClass,MultiAZ,StorageEncrypted]' --output text
```

**What you should see**

- The run deploys `AcademorixOpsData-production`, then `AcademorixOpsApps-production`, between
  `AcademorixUploadScan-production` and `AcademorixStatus`.
- `available db.t4g.medium False True`: PostgreSQL 17, single-AZ (lean), encrypted, in isolated subnets.
- The stack also creates the VPC `10.40.0.0/16` with one NAT gateway, the Valkey cache (`cache.t3.micro`, TLS
  and AUTH token), three private attachment buckets, the `academorix/ops/production/*` secrets and the AWS
  Backup vault `academorix-ops-production` (daily for 35 days, monthly for a year).

**If it fails**

- `DBInstanceNotFound`: the ops stacks were not in the run. Check that the run shows `ops: true` or that
  `INFRA_OPS_PRODUCTION` is `true`.
- A Valkey node type error: `cache.t4g.*` has no offering in me-central-1; the code uses `cache.t3.micro`.
  Send the error.

### 8.2 The apps (`AcademorixOpsApps-production`)

Time: 5 minutes now, 5 after step 10 · Profile: `ks-admin` · Region: me-central-1

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ecs describe-services --region me-central-1 \
  --cluster academorix-ops-production \
  --services chatwoot-web chatwoot-worker twenty-server twenty-worker glitchtip-web cloudflared \
  --query 'services[].[serviceName,desiredCount,runningCount]' --output text
```

**What you should see**

- Six services (lean: GlitchTip runs web and worker in one `glitchtip-web` task). Now each shows `0 0`.
- After step 10 each shows `1 1`. The apps have no load balancer and no public address; `cloudflared` is their
  only way in.

**If it fails**

- Still `0 0` after step 10: the tunnel token or the SMTP key is a placeholder (step 9 / 10 sync), or
  `/academorix/infra/production/access-ready` is not `true` (step 10). Then run the workflow again.
- A service rolls back: the app failed its health check. AWS console → me-central-1 → **ECS** → cluster
  `academorix-ops-production` → the service → **Logs**. Send the error; a fix comes as a pull request.

### 8.3 First logins (after step 10)

Time: 30 minutes · Profile: `ks-admin` (GlitchTip only) · Region: me-central-1

Do this right after step 10, while Cloudflare Access still covers the whole of `support.academorix.com`:
Chatwoot and Twenty give the first admin account to whoever arrives first. Use your email and a long, unique
password from your password manager.

1. **Chatwoot**, `https://support.academorix.com`: the installation screen → create the super admin →
   Profile (bottom left) → **Profile settings** → **Security** → turn on two-factor authentication if offered.
   Settings → **Inboxes** → **Add inbox** as `ops-integrations-uae.md` §1 says. Sign-up is off; invite agents
   from **Settings** → **Agents**. Then narrow Access on `support.` to `/app/*` and `/super_admin/*` (step 10).
2. **Twenty**, `https://crm.academorix.com`: the first sign-up creates the workspace and its admin →
   **Settings** → **Profile** → two-factor authentication if offered → invite the team from **Settings** →
   **Members**.
3. **GlitchTip**, `https://errors.academorix.com`: registration is off, so make the admin from the task:

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ecs list-tasks --region me-central-1 \
  --cluster academorix-ops-production --service-name glitchtip-web --query 'taskArns[0]' --output text
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ecs execute-command --region me-central-1 \
  --cluster academorix-ops-production --task <glitchtip-web task id> --container glitchtip --interactive \
  --command "./manage.py createsuperuser"
```

Then sign in → avatar → **Profile** → **Two-factor authentication** → add a TOTP app → save the recovery codes
in your password manager. Create the organization and the projects as `glitchtip-errors.md` says.

**What you should see:** each app shows its admin screen behind the Cloudflare Access login;
`createsuperuser` asks for an email and a password and answers `Superuser created successfully.`

**If it fails**

- `execute-command` says the Session Manager plugin is missing: `brew install --cask session-manager-plugin`.
- `createsuperuser` cannot reach the database: the exec shell does not have the `DATABASE_URL` the task's start
  command builds (Gaps, G7). Send the error; don't work around it by pasting a password into the command.
- Someone else reached Chatwoot or Twenty first: Access was not on the whole host. Tell the team, then ask for
  a reset (delete the account in the app's database through a reviewed change).

## Step 9. Secrets: Infisical → AWS (sync script)

Time: 20 minutes · Profile: `ks-admin` · Regions: me-central-1 and eu-west-1 (status)

Every database password, app key, cache token and CI-cache token is generated inside AWS and never leaves it.
You fill only the entries below. Each is created with a random placeholder in step 4 or 8; the pipeline starts
a service only when it sees a second version (it reads metadata, never a value).

| Infisical, environment `prod`, path `/infra` | AWS Secrets Manager | Region | What it is |
| --- | --- | --- | --- |
| `OPS_SMTP_PASSWORD` | `academorix/ops/production/smtp-password` | me-central-1 | Resend API key, *Sending access*, domain academorix.com |
| `STATUS_SMTP_PASSWORD` | `academorix/status/smtp-password` | eu-west-1 | a second Resend sending key |
| `STATUS_SLACK_WEBHOOK_URL` (optional) | `academorix/status/slack-webhook-url` | eu-west-1 | a Slack incoming webhook; leave it out to skip Slack |
| `DOCKERHUB_PULL_CREDENTIALS` | `ecr-pullthroughcache/docker-hub` | me-central-1 | JSON with the keys `username` and `accessToken` (a read-only Docker Hub token) |
| `OPS_TUNNEL_TOKEN`, `STATUS_TUNNEL_TOKEN`, `CI_CACHE_TUNNEL_TOKEN` | `academorix/ops/production/cloudflare-tunnel-token`, `academorix/status/cloudflare-tunnel-token`, `academorix/ci-cache/cloudflare-tunnel-token` | me-central-1, eu-west-1, me-central-1 | step 10 |

1. Resend: <https://resend.com/api-keys> → **Create API Key** → name `academorix-ops` → Permission
   **Sending access** → Domain `academorix.com` → **Add** → paste it once into Infisical as `OPS_SMTP_PASSWORD`.
   Repeat with the name `academorix-status` for `STATUS_SMTP_PASSWORD`.
2. Docker Hub: <https://app.docker.com/settings/personal-access-tokens> → **Generate new token** → description
   `academorix-ecr-pull-through` → **Public Repo Read-only** → **Generate** → in Infisical, save
   `DOCKERHUB_PULL_CREDENTIALS` as the JSON object with your Docker Hub user name and that token.
3. From the main checkout (it holds `.infisical.json`; run `infisical login` first if asked):

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy bash infra/platform/scripts/sync-secrets.sh \
  OPS_SMTP_PASSWORD STATUS_SMTP_PASSWORD STATUS_SLACK_WEBHOOK_URL DOCKERHUB_PULL_CREDENTIALS
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy bash infra/platform/scripts/secrets-ready.sh me-central-1 \
  academorix/ops/production/smtp-password ecr-pullthroughcache/docker-hub
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy bash infra/platform/scripts/secrets-ready.sh eu-west-1 \
  academorix/status/smtp-password
```

**What you should see**

- `set   academorix/ops/production/smtp-password (me-central-1) from OPS_SMTP_PASSWORD` and one `set` line per
  name you filled; `skip …` for a name not in Infisical (fine for the optional Slack URL).
- `true` twice: the entries now have your value as a second version. No value is printed anywhere.

Optional, after the next deploy creates the pull-through rule: verify the image cache and set
`/academorix/infra/registry-verified` to `true` (`infra-platform.md` §4, "Verify the image cache"). Until then
the apps pull the same pinned images straight from Docker Hub.

The CI cache's read and write tokens are generated in AWS; copy them into Infisical `/ci` as
`infra-platform.md` §10 says, keeping `TURBO_TOKEN_WRITE` away from pull-request jobs.

**If it fails**

- `infisical CLI not found` / not logged in: install it, `infisical login` (EU, `https://eu.infisical.com`).
- `ResourceNotFoundException`: the entry doesn't exist yet. The status and registry entries come from step 4,
  the ops entries from step 8.1. Run the sync after those.
- `AccessDeniedException` on `PutSecretValue`: the profile is not the KS admin; step 1.
- `false`: the sync skipped that name. Check the exact name and the `prod` / `/infra` location in Infisical.

## Step 10. Cloudflare tunnels and Access, then the access-ready flag

Time: 45 minutes plus your `/approve` · Profile: `ks-admin` · Region: me-central-1

**Tunnels.** Cloudflare dashboard → **Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel** →
**Cloudflared** → name → **Save tunnel**. On the install screen copy only the token (the long string after
`--token`) into Infisical `prod` `/infra` under the name in the table. Don't run the install command.
**Next** → **Public hostnames** → add each row. Cloudflare creates the proxied DNS records itself.

| Tunnel | Infisical name | Public hostname | Service |
| --- | --- | --- | --- |
| `academorix-ops-production` | `OPS_TUNNEL_TOKEN` | `support.academorix.com` | `HTTP` `chatwoot.ops-production.internal:3000` |
| | | `crm.academorix.com` | `HTTP` `twenty.ops-production.internal:3000` |
| | | `errors.academorix.com` | `HTTP` `glitchtip.ops-production.internal:8000` |
| `academorix-status` | `STATUS_TUNNEL_TOKEN` | `status.academorix.com` | `HTTP` `localhost:8080` |
| `academorix-ci-cache` | `CI_CACHE_TUNNEL_TOKEN` | `turbo-cache.academorix.com` | `HTTP` `localhost:3001` |
| | | `turbo-cache-write.academorix.com` | `HTTP` `localhost:3000` |

**Access (before the apps start).** Zero Trust → **Access** → **Applications** → **Add an application** →
**Self-hosted** → the host below → policy **Allow** → *Emails* (the team) or your identity provider → **Save**.

- `crm.academorix.com`: the whole host, permanently.
- `support.academorix.com`: the whole host until step 8.3 is done; then narrow it to `/app/*` and
  `/super_admin/*` so the chat widget and the email channel keep working.
- `errors.academorix.com`: everything except the SDK ingest paths `/api/*/envelope/`, `/api/*/store/` and
  `/api/*/security/`.
- `turbo-cache*.academorix.com`: no Access (the tokens protect them).

**Rate limit.** Cloudflare → `academorix.com` → **Security** → **WAF** → **Rate limiting rules** →
**Create rule** → name `chatwoot-sign-in`; when *URI Path* equals `/auth/sign_in` and *Hostname* equals
`support.academorix.com` and *Request Method* equals `POST`; same IP; 10 requests per 1 minute; **Block** for
10 minutes → **Deploy**. The same rule for `/super_admin/sign_in`.

**Then copy the tokens, tell the pipeline Access is on, and deploy:**

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy bash infra/platform/scripts/sync-secrets.sh \
  OPS_TUNNEL_TOKEN STATUS_TUNNEL_TOKEN CI_CACHE_TUNNEL_TOKEN
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ssm put-parameter --region me-central-1 \
  --name /academorix/infra/production/access-ready --type String --value true --overwrite
gh workflow run infra-platform.yml --repo academorix/academorix-legacy --ref main -f action=deploy
# When the "Approve production: infra-platform …" issue opens, read it and comment exactly: /approve
curl -sS -o /dev/null -w '%{http_code} support\n' https://support.academorix.com/
curl -sS -o /dev/null -w '%{http_code} status\n' https://status.academorix.com/
```

**What you should see**

- Three `set …` lines from the sync (no values).
- After the approved deploy: each tunnel shows **Healthy** in Zero Trust → **Networks** → **Tunnels**; step 7
  and step 8.2 show `1 1`.
- `302 support` (Cloudflare Access sends you to its login) and `200 status`.
- Then do step 8.3.

**If it fails**

- A tunnel stays **Inactive**: its token is still the placeholder (sync again) or the task did not restart
  (run the workflow with **restart** ticked: **Actions** → *infra-platform* → **Run workflow** → `deploy`,
  `restart` → approve).
- `502` on a host: the tunnel runs but the service is not up yet (health checks allow 5 minutes), or the
  public hostname's service row has a typo. Compare it with the table.
- `200` on `support.` or `crm.` without a login: Access is not on that host. Fix it before anyone else visits.

## Step 11. GitHub Environments and variables for the Encore deploys

Time: 15 minutes · Profile: none (GitHub) · Region: —

**How the code does it.** There are no GitHub Environments named `staging-aws` or `prod-aws`: those are
**Encore** environment names. `.github/workflows/backend.yml` rolls out to Encore from the GitHub Environment
`staging` (pushes to `main`) and `production` (Run workflow with `env` = `prod`, after `/approve`). Two
repository variables choose the Encore environment: `STAGING_ENCORE_ENV` and `PROD_ENCORE_ENV` (Gaps, G3).

What to set (names only; secret values come from Infisical `/ci` through its GitHub sync and are never typed
here):

| Where | Name | Kind | Value / note |
| --- | --- | --- | --- |
| Environment `staging` | `ENCORE_CLIENT_ID`, `ENCORE_CLIENT_SECRET` | secrets | the Encore OAuth client (Infisical `/ci`, staging) |
| Environment `staging` | deployment branches | rule | `main` |
| Environment `production` | `ENCORE_CLIENT_ID`, `ENCORE_CLIENT_SECRET` | secrets | the same OAuth client, production copy |
| Environment `production` | deployment branches | rule | `main` only |
| Repository | `PRODUCTION_APPROVERS` | variable | your GitHub login (step 3) |
| Repository | `STAGING_ENCORE_ENV` | variable | `staging-aws`, set in step 12.1 (this is the staging cutover) |
| Repository | `PROD_ENCORE_ENV` | variable | `prod-aws`, set in step 12.2 (this makes `prod-aws` the production target) |
| Repository | `INFRA_OPS_PRODUCTION` | variable | `true` (step 8.1) |
| Repository | `OPS_APPS_STAGING`, `INFRA_PROFILE`, `INFRA_BEDROCK` | variables | leave unset at launch (lean profile, no staging ops apps, no Bedrock user) |

Clicks:

1. GitHub → `academorix/academorix-legacy` → **Settings** → **Environments** → `staging` →
   **Deployment branches and tags** → **Selected branches and tags** → **Add deployment branch or tag rule** →
   `main` → **Add rule**. Under **Environment secrets** check that `ENCORE_CLIENT_ID` and
   `ENCORE_CLIENT_SECRET` are listed (Infisical's GitHub sync fills them; if not, add them from Infisical by
   hand with **Add environment secret**).
2. The same for `production`, with `main` only.
3. Encore: <https://app.encore.dev> → app `academorix-xt52` → **Settings** → **OAuth Clients**: the client used
   by CI must be allowed to deploy `staging-aws` and `prod-aws`. **Settings** → **Git**: automatic deploys
   stay off for these environments (CI is the only path, `backend.yml` header).

```bash
gh api repos/academorix/academorix-legacy/environments/staging --jq '{name, deployment_branch_policy}'
gh api repos/academorix/academorix-legacy/environments/production --jq '{name, deployment_branch_policy}'
gh secret list --repo academorix/academorix-legacy --env staging
gh secret list --repo academorix/academorix-legacy --env production
gh variable list --repo academorix/academorix-legacy
```

**What you should see:** both environments with a branch policy; `ENCORE_CLIENT_ID` and `ENCORE_CLIENT_SECRET`
in both secret lists (names and dates only); `PRODUCTION_APPROVERS` and `INFRA_OPS_PRODUCTION` in the
variables, and no `STAGING_ENCORE_ENV` / `PROD_ENCORE_ENV` yet.

**If it fails:** `HTTP 404` for an environment: create it (**Settings** → **Environments** → **New
environment**, exact name). A secret missing: point the Infisical `/ci` GitHub sync at that environment, or
add it by hand.

## Step 12. First Encore deploys: `staging-aws`, then `prod-aws`

`staging-aws` (Development) and `prod-aws` (Production) already exist in Encore, in this account and region,
but have never been deployed (`docs/HANDOVER.md` §5.1). The first deploy makes Encore create everything in
cost table (b). Two things first:

- **Right-size before you deploy, or right after.** Encore → `academorix-xt52` → **Environments** →
  `staging-aws` → **Infrastructure**: database instance class and Multi-AZ, cache node type. Encore's
  defaults cost about US$1,054 a month per environment here; the right-sized choice in cost (b) about US$262.
  Also note whether the environment uses Fargate or EKS, and RDS or Aurora (fixed at creation).
- **Every declared secret needs a value in the environment.** Encore refuses to provision while one is
  undefined. An empty value in Infisical means "provider off" and is synced too.

### 12.1 `staging-aws`

Time: 1 hour · Profile: none (Infisical, Encore, GitHub) · Region: me-central-1 (Encore's)

**Warning:** `STAGING_ENCORE_ENV=staging-aws` also moves the staging frontends to the `academorix.online`
Workers (`frontends.yml`). This is the staging cutover of `review-loop.md` §4.7; do its DNS, custom domain and
provider-redirect steps (§4.1 to §4.5) first, or accept that staging moves now (Gaps, G4).

```bash
bash tools/scripts/secrets/check-secrets.sh staging
bash tools/scripts/secrets/sync-to-encore.sh staging env=staging-aws
gh variable set STAGING_ENCORE_ENV --repo academorix/academorix-legacy --body staging-aws
gh workflow run backend.yml --repo academorix/academorix-legacy --ref main -f env=staging
gh run list --repo academorix/academorix-legacy --workflow backend.yml --limit 3
curl -fsS https://staging-aws-academorix-xt52.encr.app/health
```

**What you should see**

- `check-secrets.sh`: `OK` or `EMPTY` per name, no `MISSING` and no `WRONG`.
- The sync lists the names it set for `staging-aws`, without values.
- The `backend` run: the Encore test shards, then `deploy staging (Encore, skip_tests)` with a line
  `rollout … → https://app.encore.dev/academorix-xt52/envs/staging-aws/deploys/…` and the build, infra and
  deploy states until `completed / success`. The first infra provisioning can take most of the 40 minutes the
  job allows.
- `/health` answers with status 200.
- Then: **Actions** → *infra-platform* → **Run workflow** → `deploy` (and approve). Discovery finds
  `staging-aws`'s `care-files` bucket and switches GuardDuty Malware Protection on for it
  (`/academorix/infra/staging/protected-upload-buckets` names it). Upload a file with the EICAR test string in
  the staging console: within about two minutes it shows "Failed the virus scan" and the alert email arrives.

**If it fails**

- `MISSING` from `check-secrets.sh`: add the name in Infisical (`/services/backend`, Staging); empty is
  allowed. Then sync again.
- The rollout ends with an infra error about a secret: a declared secret has no value in `staging-aws`. Sync
  that name.
- The deploy job says `ENCORE_CLIENT_ID / ENCORE_CLIENT_SECRET not set`: step 11.
- The rollout ends in an Encore infrastructure error (quota, instance class not offered in me-central-1): open
  the deploy link, copy the error and send it. To go back: `gh variable delete STAGING_ENCORE_ENV --repo
  academorix/academorix-legacy`; `main` deploys to Encore Cloud `staging` again.

### 12.2 `prod-aws`, behind the production approval

Time: 1 hour plus your `/approve` · Profile: `ks-admin` (the last line only) · Region: me-central-1

**Warning:** `PROD_ENCORE_ENV=prod-aws` makes `prod-aws` the target of **every** production backend deploy
from now on. `api.academorix.com` keeps pointing at Encore Cloud `prod` until you move it, and production
data is not copied by any script (Gaps, G12). First make the production scan user's key (step 5, production)
and right-size `prod-aws` in Encore.

```bash
bash tools/scripts/secrets/check-secrets.sh prod
bash tools/scripts/secrets/sync-to-encore.sh prod env=prod-aws
gh variable set PROD_ENCORE_ENV --repo academorix/academorix-legacy --body prod-aws
gh workflow run backend.yml --repo academorix/academorix-legacy --ref main -f env=prod
# When the "Approve production: backend → Encore prod" issue opens, read it and comment exactly: /approve
curl -fsS https://prod-aws-academorix-xt52.encr.app/health
# Once prod-aws's buckets exist: remove the "none" pin from step 4 so discovery protects them
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ssm delete-parameter --region me-central-1 \
  --name /academorix/infra/production/encore-upload-buckets
```

**What you should see**

- The same as 12.1, for `prod-aws`, after your `/approve`. The deploy job runs in the GitHub Environment
  `production`.
- `/health` answers with status 200.
- Then run *infra-platform* `deploy` once more and approve: `AcademorixUploadScan-production` now protects
  `prod-aws`'s `care-files` bucket (`/academorix/infra/production/protected-upload-buckets`).

**If it fails**

- `PROD_ENCORE_ENV=…: production is prod or prod-aws only`: a typo in the variable.
- `approve-production` fails: `/deny`, timeout or `PRODUCTION_APPROVERS` (step 3). Run the workflow again.
- The next *infra-platform* run fails in discovery with "several buckets match": pin the right name, as
  `infra-platform.md` §6 says.
- To stop production deploys going to `prod-aws`: delete the variable
  (`gh variable delete PROD_ENCORE_ENV --repo academorix/academorix-legacy`); production goes back to Encore
  Cloud `prod`.

## Step 13. Final checks

Time: 20 minutes · Profile: `ks-admin` · Regions: me-central-1, eu-west-1, us-east-1

```bash
for s in AcademorixInfraCi AcademorixSecurity AcademorixRegistry AcademorixCiCache AcademorixUploadScan-staging \
         AcademorixUploadScan-production AcademorixOpsData-production AcademorixOpsApps-production; do
  printf '%s ' "$s"
  AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws cloudformation describe-stacks --region me-central-1 \
    --stack-name "$s" --query 'Stacks[0].StackStatus' --output text
done
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws cloudformation describe-stacks --region eu-west-1 \
  --stack-name AcademorixStatus --query 'Stacks[0].StackStatus' --output text
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws cloudformation describe-stacks --region us-east-1 \
  --stack-name AcademorixBudgets --query 'Stacks[0].StackStatus' --output text
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ssm get-parameter --region me-central-1 \
  --name /academorix/infra/production/protected-upload-buckets --query Parameter.Value --output text
gh workflow run infra-platform.yml --repo academorix/academorix-legacy --ref main -f action=drift
```

**What you should see:** every stack `CREATE_COMPLETE` or `UPDATE_COMPLETE`; the protected-buckets parameter
names `prod-aws`'s `care-files` bucket; the drift run ends green with every stack `IN_SYNC` in its summary.

Tick each line:

- [ ] Alerts: the SNS subscription is confirmed; a test alarm or the budget email reached you.
- [ ] Security: GuardDuty, Access Analyzer, AWS Config and the trail `academorix-account-trail` are on (or the
      account's existing ones were kept, step 2).
- [ ] Upload scan: an EICAR upload fails the scan on `staging-aws` and on `prod-aws`, and the alert arrives.
- [ ] Budgets: eight budgets listed (step 6); the account budget fits what you chose in step 12.
- [ ] Status: `https://status.academorix.com` answers and every check is green.
- [ ] Ops apps: `support.`, `crm.` and `errors.academorix.com` ask for the Cloudflare Access login; each has
      one admin (you) with two-factor on; Access on `support.` is narrowed to `/app/*` and `/super_admin/*`.
- [ ] Backups: AWS Backup vault `academorix-ops-production` shows a recovery point after the first night.
- [ ] Secrets: every owner-filled entry returns `true` from `secrets-ready.sh`; nothing secret was typed in a
      terminal or a file.
- [ ] Encore: `staging-aws` and `prod-aws` answer `/health` with 200 and their Infrastructure pages show the
      sizes you chose, all in me-central-1.
- [ ] Production: the last backend and infra production deploys each have an approved "Approve production"
      issue.
- [ ] Cost: after a week, Billing → **Cost Explorer**, grouped by the tag `component`, roughly matches tables
      (a) and (b).

**If it fails:** a stack in `*_FAILED` or `ROLLBACK_*`: open the run that deployed it and send its error. A
drift issue (`infra-drift` label): someone changed a resource by hand; undo it in the console or ask for the
change in code (`infra-platform.md` §11).

## Step 14. End-to-end proof of the whole chain

Time: 90 minutes · Profile: `ks-admin` (the alarm line only) · Region: me-central-1

Run this once after step 13, to prove every link works before you pause (step 15): CI sign-in, a deploy,
health, demo data, the smoke suite, the virus scan, the status page, the three tools, a crash report and an
alert. What runs where:

- **CI sign-in and infra state:** the `infra-platform` workflow with `action=drift` (read-only plan role).
- **The deploy path:** `backend.yml` with `env=staging` and `skip-tests` (a redeploy of the commit that already
  passed), which rolls out to `staging-aws` while `STAGING_ENCORE_ENV=staging-aws`, then runs its own
  "Provider smoke test (staging)" step against `https://api.academorix.online` (or Encore's own URL).
- **The smoke suite:** `tests/e2e/smoke`, run from your Mac with
  `pnpm --filter @academorix/e2e smoke:staging` (`docs/standards/release-smoke-checklist.md`). No workflow runs
  it: `e2e.yml` leaves the `smoke*` projects out, and `e2e.yml` and `api-e2e.yml` both test a local
  `encore run` (`API_URL=http://localhost:4000`), never a deployed environment (Gaps, G16).
- **Runway** (`tools/runway`): report only, it deploys nothing. It is on the branch
  `backup/feat--deploy-units-2026-11-16`, not on `main` (Gaps, G15); run its lines once it has landed.

The smoke suite signs in with demo-world accounts (`docs/DEMO-ACCOUNTS.md`), so it needs the
`academorix.online` hosts of the staging cutover (step 12.1 warning). The password is read from Infisical into
the shell, never printed or typed.

```bash
gh workflow run infra-platform.yml --repo academorix/academorix-legacy --ref main -f action=drift
gh workflow run backend.yml --repo academorix/academorix-legacy --ref main -f env=staging -f skip-tests=true
bash tools/scripts/seed-env.sh staging-aws
export SMOKE_WEB_URL=https://academorix.online SMOKE_CONSOLE_URL=https://app.academorix.online SMOKE_API_URL=https://api.academorix.online
export SMOKE_USER_EMAIL=reem@elite.academy SMOKE_COACH_EMAIL=omar@elite.academy SMOKE_ACADEMY="Elite Sports Academy"
export SMOKE_USER_PASSWORD="$(infisical secrets get DemoAccountPassword --env staging --path /services/backend --plain --silent)"
export SMOKE_COACH_PASSWORD="$SMOKE_USER_PASSWORD"
pnpm --filter @academorix/e2e exec playwright install chromium
pnpm --filter @academorix/e2e smoke:staging
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws cloudwatch set-alarm-state --region me-central-1 \
  --alarm-name academorix-security-RootUsage --state-value ALARM --state-reason "end-to-end check, not a real event"
node tools/runway/bin/runway.mjs check
node tools/runway/bin/runway.mjs explain backend --env staging-aws
node ci/scripts/last-deployed-sha.mjs --workflow backend.yml --ref main --head "$(git rev-parse origin/main)" \
  --fallback "$(git rev-parse origin/main~1)"
unset SMOKE_USER_PASSWORD SMOKE_COACH_PASSWORD
```

Then, by hand, in this order:

1. **Upload scan:** in `https://app.academorix.online`, upload a file with the EICAR test string: it shows
   "Failed the virus scan" within about two minutes and the alert email arrives (step 12.1).
2. **Status page:** `https://status.academorix.com` shows every check green.
3. **Tools:** sign in to `support.`, `crm.` and `errors.academorix.com` through Cloudflare Access with your
   two-factor (step 8.3).
4. **Crash report:** with the console's DSN pointing at GlitchTip (`glitchtip-errors.md` steps 1 to 6), open
   the staging console, and in the browser's developer console run
   `setTimeout(() => { throw new Error("glitchtip check") })`. The event arrives in the GlitchTip project
   `academorix-console` within a minute.
5. **Budget alert:** see "If it fails" below; it can't be forced from here.

**What you should see (green)**

- `infra-platform` drift run: green; its summary lists every stack `IN_SYNC` (none `DRIFTED`) and no
  "Undeployed changes".
- `backend` run: `deploy staging (Encore, skip_tests)` ends `completed / success` for `staging-aws`, and the
  step "Provider smoke test (staging)" is green.
- `seed-env.sh`: the run is queued, then finishes with its coverage lines and no error.
- Playwright: every test `passed`, `0 failed`; the `@mutating` tests are skipped (they run only with
  `SMOKE_ALLOW_WRITES=1` on a dedicated smoke tenant).
- An email "ALARM: academorix-security-RootUsage" from the alerts topic within a few minutes, then "OK" once
  the alarm evaluates again (about 5 minutes; no root use, so it returns to OK on its own).
- `runway check` exits 0. `runway explain` prints the Encore driver's commands for `staging-aws` and ends with
  the equivalence check holding. `last-deployed-sha.mjs` prints one SHA: the head of the newest `backend.yml`
  push run on `main` whose deploy jobs all succeeded (its stderr says `last-deployed` or `fallback`).

**Resetting the runway.** There is no stored state to reset. `ci/scripts/last-deployed-sha.mjs` reads GitHub's
run history each time: the base is the newest completed push run of the workflow on the branch whose
`deploy …` jobs all succeeded, and only if that SHA is an ancestor of the head; otherwise it uses
`--fallback`. So the first fully green push deploy of `backend.yml` on `main` after this proof is the new
base. Nothing to delete, no file to edit.

**If it fails**

- The drift run fails at "Configure AWS credentials": step 3. A stack `DRIFTED`: someone changed it by hand;
  the run opens an `infra-drift` issue.
- The backend run skips its deploy with a notice about `ENCORE_CLIENT_ID`: step 11.
- `seed-env.sh` refuses or can't reach the API: `api.academorix.online` is not attached yet
  (`review-loop.md` §4.2). Do the cutover steps first.
- Playwright says a `SMOKE_*` variable is missing: one export line didn't run. It fails at sign-in: the
  environment was not seeded, or `DemoAccountPassword` in Infisical `staging` differs from the one synced to
  `staging-aws` (run `sync-to-encore.sh staging env=staging-aws DemoAccountPassword` and seed again).
- No alarm email: the SNS subscription was never confirmed (step 4).
- The crash event doesn't arrive: the console still has the old DSN (redeploy the frontends after
  `glitchtip-errors.md` step 5), or Access blocks the ingest paths (step 10: `/api/*/envelope/` and
  `/api/*/store/` must be outside Access).
- Budget alert: AWS Budgets has no test button, and the amounts can't be lowered without a code change
  (Gaps, G6). It is proven by the first real 50% email; check the budgets exist (step 6).
- `node tools/runway/bin/runway.mjs` not found: runway has not landed on `main` yet (Gaps, G15).

## Step 15. Pause until launch, and resume

After step 14 has proved the chain, bring the account down to the cheapest state that keeps the data and the
set-up. What the code and the services allow:

| Part | Can it pause? | How |
| --- | --- | --- |
| Ops apps (Chatwoot, Twenty, GlitchTip, cloudflared) | yes, to zero tasks | `ci-context.sh` sets `ops.production.run=false` when `/academorix/infra/production/access-ready` is not `true`; the next deploy sets every desired count to 0 |
| Ops database (RDS) | yes, stopped | `aws rds stop-db-instance`; **AWS starts a stopped database again after 7 days**, so repeat the stop line each week |
| Ops cache (Valkey) | no | ElastiCache can't be stopped; only deleting the stack removes it (Gaps, G18) |
| Ops NAT gateway | no | `ops.<stage>.natGateways` must be 1 or 2 (`config.ts`); there is no flag for 0 (Gaps, G18) |
| Status page, CI cache | not by a flag | they run whenever their secrets are filled (`status.run`, `ciCache.run`); stopping them by hand opens an `infra-drift` issue (Gaps, G19). Leave them on: about US$36 a month together |
| Security, budgets, upload scan, registry | keep on | they cost little and guard the account |
| Encore `staging-aws`, `prod-aws` | only the database | Encore documents no pause and no scale-to-zero. Its load balancer, NAT gateway, caches and Fargate tasks keep running until the environment is deleted. You can stop its RDS instance in AWS (not covered by Encore's docs; the app is down while it is stopped) (Gaps, G20) |

### Monthly cost while paused

Same Price List figures as the cost section; (A) marks an assumption.

**Ops stacks, paused** (`AcademorixOpsData-production`, `AcademorixOpsApps-production`)

| Resource that keeps costing | Unit price (US$) | Quantity | Month (US$) |
| --- | --- | --- | --- |
| RDS gp3 storage, 50 GB (instance stopped) | 0.14 per GB-month | 50 GB | 7.00 |
| RDS and AWS Backup storage above the free allowance, incl. the pause snapshot | 0.1045 per GB-month | 20 GB (A) | 2.09 |
| ElastiCache Valkey `cache.t3.micro` (can't be stopped) | 0.01584 per hour | 730 h | 11.56 |
| NAT gateway (can't be removed) | 0.0528 per hour | 730 h | 38.54 |
| Public IPv4 of the NAT gateway | 0.005 per hour | 730 h | 3.65 |
| KMS keys | 1.00 per key | 2 | 2.00 |
| Secrets Manager | 0.40 per secret | 11 | 4.40 |
| CloudWatch Logs ingest (VPC flow logs only) | 0.63 per GB | 0.5 GB (A) | 0.32 |
| CloudWatch Logs storage | 0.033 per GB-month | 10 GB (A) | 0.33 |
| CloudWatch alarms | 0.10 per alarm | 4 | 0.40 |
| S3 attachment buckets | 0.025 per GB-month | 5 GB (A) | 0.12 |
| Route 53 private hosted zone (Cloud Map) | 0.50 per zone | 1 | 0.50 |
| **Subtotal** | | | **70.92** |

**Everything else of `infra/platform`, unchanged:** security 20.08, registry 0.80, upload scan about 0, status
page 13.38, CI cache 22.31. With the ops stacks paused: **about US$127 a month**. If you also stop the status
page and the CI cache by hand (their KMS keys and secrets stay): about US$97.

**Encore, per environment, with only its database stopped** (everything else keeps running):

| Resource that keeps costing | Unit price (US$) | Quantity | Month (US$) |
| --- | --- | --- | --- |
| RDS storage, 10 GB gp2 (instance stopped) | 0.1397 per GB-month | 10 GB | 1.40 |
| ElastiCache, 2 × `cache.t3.micro` (right-sized; 4 × `cache.m7g.large` at the defaults = 558.30) | 0.0198 per node-hour | 1,460 node-h | 28.91 |
| Fargate x86, 1 vCPU and 2 GB (A) | 0.0526 / 0.0058 per hour | 730 h | 46.87 |
| Application Load Balancer | 0.028224 per hour | 730 h | 20.60 |
| Public IPv4, ALB × 2 and NAT | 0.005 per hour | 2,190 h | 10.95 |
| NAT gateway | 0.0528 per hour | 730 h | 38.54 |
| SQS receive calls, 264 subscriptions (A) | 0.44 per million | 34.7 million | 15.26 |
| Secrets Manager, 86 (A) | 0.40 per secret | 86 | 34.40 |
| CloudWatch Logs, ECR, Route 53 zone (A) | | | 1.33 |
| **Per environment, right-sized** | | | **198.26** |
| **Per environment, at Encore's defaults** | | | **729.04** |

| While paused | Month (US$) |
| --- | --- |
| 15.1 only (ops paused, Encore databases stopped, Encore right-sized) | **about 524** |
| 15.1 only, Encore at its defaults | about 1,586 |
| 15.1 and 15.2 (Encore environments deleted, their snapshots kept, about 20 GB) | **about 130** (about 99 with the status page and CI cache stopped by hand) |

So pausing the ops stacks saves about US$200 a month; Encore keeps most of its cost until its environments
are deleted. "Almost nothing" in this account means 15.1 plus 15.2: about US$130, most of it the ops NAT
gateway, the security baseline and the CI cache.

### 15.1 Pause the ops apps and stop the databases

Time: 30 minutes plus your `/approve` · Profile: `ks-admin` · Region: me-central-1

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ssm put-parameter --region me-central-1 \
  --name /academorix/infra/production/access-ready --type String --value false --overwrite
gh workflow run infra-platform.yml --repo academorix/academorix-legacy --ref main -f action=deploy
# When the "Approve production: infra-platform …" issue opens, read it and comment exactly: /approve
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ecs describe-services --region me-central-1 \
  --cluster academorix-ops-production \
  --services chatwoot-web chatwoot-worker twenty-server twenty-worker glitchtip-web cloudflared \
  --query 'services[].[serviceName,desiredCount,runningCount]' --output text
gh variable delete STAGING_ENCORE_ENV --repo academorix/academorix-legacy
gh variable delete PROD_ENCORE_ENV --repo academorix/academorix-legacy
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds stop-db-instance --region me-central-1 \
  --db-instance-identifier academorix-ops-production --db-snapshot-identifier academorix-ops-production-pause-$(date +%Y%m%d)
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds describe-db-instances --region me-central-1 \
  --query 'DBInstances[].[DBInstanceIdentifier,DBInstanceStatus,DBInstanceClass,MultiAZ]' --output table
# Encore's databases: take the two identifiers from the table above (not academorix-ops-production)
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds stop-db-instance --region me-central-1 \
  --db-instance-identifier <staging-aws database> --db-snapshot-identifier staging-aws-pause-$(date +%Y%m%d)
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds stop-db-instance --region me-central-1 \
  --db-instance-identifier <prod-aws database> --db-snapshot-identifier prod-aws-pause-$(date +%Y%m%d)
```

**What you should see**

- The approved deploy changes only `AcademorixOpsApps-production` (desired counts to 0). The ECS check shows
  `0 0` for all six services.
- The two variables are gone: `main` deploys to Encore Cloud `staging` again (as before the cutover), and
  production backend deploys go to Encore Cloud `prod`. Nothing deploys to a stopped database.
- `stop-db-instance` answers with the status `stopping`; a few minutes later the table shows `stopped` for
  all three databases, and **RDS** → **Snapshots** lists the three pause snapshots.
- Each week, before day 7, run the three `stop-db-instance` lines again without `--db-snapshot-identifier`
  (AWS restarts a stopped database after 7 days; nothing in this account alerts you when it does).
- The status page reports Support, CRM and Errors as down, and emails once per check. That is expected while
  paused.

**If it fails**

- The ops services stay at `1 1`: the parameter still says `true`, or the run was not approved.
- `InvalidDBInstanceState`: the database is already stopped or still starting; wait and run the line again.
- An Encore database refuses to stop: leave it running (it is the smallest part of Encore's cost) and do 15.2,
  or keep everything as is.
- A nightly `infra-platform` run queues a deploy: it found a change on `main`; it still waits for your
  `/approve`. Leave the issue unanswered (it expires after 24 hours) while paused.

### 15.2 Optional, the cheapest: delete the two Encore environments

Time: 20 minutes · Profile: `ks-admin` · Region: me-central-1

Only while neither environment holds real data: `staging-aws` holds the demo world (re-seeded in minutes) and
`prod-aws` holds nothing real before the production cutover. **If `prod-aws` has real data, don't do this.**
Resuming means creating both environments again and repeating step 12 (about 2 to 3 hours). Secrets come back
from Infisical with the sync script.

1. Snapshots first (the pause snapshots of 15.1 are enough if nothing ran since; otherwise take new ones):
   the command block below, first two lines.
2. <https://app.encore.dev> → app `academorix-xt52` → **Environments** → `staging-aws` → its settings → delete
   the environment (admin only; you type a confirmation). Encore then lists the AWS resources it will remove:
   approve the deletion. The same for `prod-aws`. (From Encore's docs: Encore never deletes cloud resources
   without that approval, and stateful resources and databases with deletion protection are kept.)
3. Run the check lines of the block: anything Encore left behind still costs money.
4. Pin the production upload buckets to `none` again (step 4's first command): discovery would otherwise fail
   every `infra-platform` run once `prod-aws`'s `care-files` bucket is gone.

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds describe-db-snapshots --region me-central-1 \
  --snapshot-type manual --query 'DBSnapshots[].[DBSnapshotIdentifier,Status,AllocatedStorage]' --output table
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds describe-db-instances --region me-central-1 \
  --query 'DBInstances[].[DBInstanceIdentifier,DBInstanceStatus]' --output table
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws elasticache describe-replication-groups --region me-central-1 \
  --query 'ReplicationGroups[].[ReplicationGroupId,Status]' --output table
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ec2 describe-nat-gateways --region me-central-1 \
  --filter Name=state,Values=available --query 'NatGateways[].[NatGatewayId,VpcId]' --output table
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ssm put-parameter --region me-central-1 \
  --name /academorix/infra/production/encore-upload-buckets --type String --value none --overwrite
```

**What you should see:** the pause snapshots `available`; only `academorix-ops-production` (stopped) among the
databases, only the ops Valkey group among the caches, and one NAT gateway (the ops VPC `10.40.0.0/16`).

**If it fails:** an Encore database is still listed: Encore kept it because of deletion protection. It keeps
costing its storage (stopped) or its instance (running). Ask Encore support how they expect it to be removed;
don't delete it by hand before its snapshot shows `available`.

### 15.3 Resume

Time: 30 minutes plus your `/approve` (after 15.2: plus 2 to 3 hours for step 12) · Profile: `ks-admin` ·
Region: me-central-1

After 15.2 only: create `staging-aws` (Development) and `prod-aws` (Production) again in Encore, on AWS account
393764321955, region me-central-1, with the sizes from cost table (b); then do step 12 (it syncs the secrets and
sets the two variables), skip the Encore lines below, and finish with step 14.

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds start-db-instance --region me-central-1 \
  --db-instance-identifier academorix-ops-production
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds start-db-instance --region me-central-1 \
  --db-instance-identifier <staging-aws database>
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds start-db-instance --region me-central-1 \
  --db-instance-identifier <prod-aws database>
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds wait db-instance-available --region me-central-1 \
  --db-instance-identifier academorix-ops-production
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ssm put-parameter --region me-central-1 \
  --name /academorix/infra/production/access-ready --type String --value true --overwrite
gh workflow run infra-platform.yml --repo academorix/academorix-legacy --ref main -f action=deploy
# When the "Approve production: infra-platform …" issue opens, read it and comment exactly: /approve
gh variable set STAGING_ENCORE_ENV --repo academorix/academorix-legacy --body staging-aws
gh variable set PROD_ENCORE_ENV --repo academorix/academorix-legacy --body prod-aws
gh workflow run backend.yml --repo academorix/academorix-legacy --ref main -f env=staging -f skip-tests=true
curl -fsS https://staging-aws-academorix-xt52.encr.app/health
```

**What you should see:** the databases `available` (the wait line returns when the ops one is); after the
approved deploy, step 8.2 shows `1 1` for the six ops services; the backend run rolls out to `staging-aws` and
`/health` answers 200. Then run step 14 again to prove the chain.

**If it fails**

- A service rolls back after the resume: the database was not yet `available` when the tasks started. Run the
  `infra-platform` workflow again with **restart** ticked and approve.
- `/health` fails: Encore's tasks may need a redeploy after their database was stopped. Run the backend line
  again; send the rollout error if it still fails.
- Production: the next production backend deploy (`gh workflow run backend.yml … -f env=prod`) goes to
  `prod-aws` and waits for your `/approve`, as in step 12.2.

## Gaps

Found while writing this checklist against the code on `launch/merged-2026-11-16`. None is fixed here.

- **G1. The infrastructure code is not on `main`.** `origin/main` has no `infra/` folder and no
  `.github/workflows/infra-platform.yml`; they are on `launch/merged-2026-11-16`. The deploy roles trust only
  `infra-platform.yml` on `refs/heads/main`, and `infra-platform.md` §2 says to bootstrap from `main` after the
  merge. Nothing in steps 2 to 10 works until it lands.
- **G2. Resolved.** The repository's OIDC subject is already customised with the immutable ids the roles trust (step 3 checks it). Was: **the OIDC subject uses fixed GitHub ids.** `DEFAULT_GITHUB_SUB_PREFIX` in `infra/platform/src/config.ts`
  is `repo:academorix@298895523/academorix-legacy@1394036842`. If the move to the `academorix` organization
  changed the owner or repository id, every role refuses CI until the code changes.
- **G3. No GitHub Environments named `staging-aws` or `prod-aws`.** `backend.yml` uses the GitHub Environments
  `staging` and `production` and the repository variables `STAGING_ENCORE_ENV` / `PROD_ENCORE_ENV`. GitHub's
  required reviewers are not available on this plan, so the production gate is the `approve-production` issue,
  not an Environment reviewer.
- **G4. No way to deploy `staging-aws` or `prod-aws` on its own.** `STAGING_ENCORE_ENV=staging-aws` also moves
  the staging frontends (the cutover in `review-loop.md` §4.7, whose step 1 wants `staging-aws` healthy before
  the variable is set, without saying how). `PROD_ENCORE_ENV=prod-aws` makes `prod-aws` the production
  target. `tools/scripts/deploy-backend.sh` accepts only `staging` or `prod`.
- **G5. The repository does not document what Encore creates in AWS or how big it is.** Cost (b) rests on
  Encore's public documentation and assumptions. Encore's documented cache default, `cache.m6g.large`, has no
  ElastiCache price in me-central-1. Whether the environments were created on Fargate or EKS, RDS or Aurora,
  and with which sizes, is visible only in the Encore dashboard.
- **G6. Budgets can't be changed without a code change.** `config.ts` reads `budget.<name>` from CDK context,
  but `scripts/ci-context.sh` never passes it, so the defaults (account US$1,500) always apply. At Encore's
  default sizes, cost (a) + (b) is above the account budget.
- **G7. The GlitchTip admin command may not reach the database.** `infra-platform.md` §9 runs
  `./manage.py createsuperuser` through ECS Exec, but the task builds `DATABASE_URL` and `VALKEY_URL` in its
  start command only (`ops-apps-stack.ts`); an exec session does not have them.
- **G8. Upload-bucket discovery blocks every run while `prod-aws` has no buckets.** `ci-context.sh` runs
  discovery for both stages in every job (staging deploy, production deploy, PR diff, nightly drift), so the
  production failure stops all of them, not only production. `infra-platform.md` §6 describes it as a
  production-only failure and §1 doesn't ask for the `none` pin before the first deploy; step 4 here sets it.
- **G9. The status page doesn't watch the UAE environments.** `infra/platform/config/gatus.yaml` checks the
  Encore Cloud hosts (`api.academorix.com`, `staging.api.academorix.com`, the apps), not `staging-aws`,
  `prod-aws` or `api.academorix.online`.
- **G10. `docs/runbooks/ci.md` is out of date for infra.** "What is gated" says `infra-platform.yml` is on
  branch `feat/infra-platform` and gated "once adopted"; the workflow already calls `approve-production`.
- **G11. Staging ops hosts don't match the Chatwoot pin.** With `OPS_APPS_STAGING=true` the staging Chatwoot is
  `support-staging.academorix.com` (`config.ts`), but `ops-integrations-uae.md` says the console, app and server
  accept only `https://support.academorix.com` or a `support` host under `academorix.online`.
- **G12. No production data move.** Nothing in the code or runbooks copies data from Encore Cloud `prod` to
  `prod-aws`, or moves `api.academorix.com`. Step 12.2 only deploys the code.
- **G13. Secrets Manager count per Encore environment is unknown.** 86 declared secrets would be 86 entries
  (US$34 a month) per environment if Encore keeps one entry per secret; Encore's docs don't say.
- **G14. Two stacks are outside me-central-1 by design.** The brief asked for everything in me-central-1; the
  code puts the status page in eu-west-1 and the budgets in us-east-1. Neither holds personal data (tested in
  `infra/platform/test`).
- **G15. Runway is not on `main` or the launch branch.** `tools/runway`, `ci/scripts/last-deployed-sha.mjs`,
  `.github/workflows/deploy-plan.yml` and the `runway.yaml` files exist only on
  `backup/feat--deploy-units-2026-11-16`. Runway is report-only (shadow): it plans and explains, it deploys
  nothing, and no workflow uses `last-deployed-sha.mjs` yet.
- **G16. No workflow runs the smoke suite against a deployed environment.** `e2e.yml` leaves out the `smoke*`
  projects, and `e2e.yml` / `api-e2e.yml` test a local `encore run` only. The smoke suite runs from a laptop,
  and there is no stored home for `SMOKE_*` values: step 14 maps the demo accounts onto them by hand.
- **G17. A budget alert can't be tested.** No test notification in AWS Budgets, and the amounts are fixed in
  code (G6).
- **G18. The ops NAT gateway and Valkey cache can't be paused.** `config.ts` accepts `natGateways` of 1 or 2
  only, and ElastiCache can't be stopped. Deleting `AcademorixOpsData-production` is not a pause: production
  keeps its database, buckets and secrets on delete (`RETAIN`), and their fixed names would clash when the
  stack is created again.
- **G19. No off switch for the status page and CI cache.** `status.run` and `ciCache.run` follow only whether
  their secrets are filled; scaling them to 0 by hand shows up as drift.
- **G20. Encore has no documented pause.** Its docs describe only deleting an environment (admin, typed
  confirmation, infrastructure deletion approved in the dashboard; stateful resources and protected databases
  kept). Stopping Encore's RDS instance from AWS is not covered by Encore's docs, and what remains in the account
  after a delete is not documented.
- **G21. Nothing re-stops a stopped database.** AWS starts a stopped RDS instance after 7 days; the repository
  has no schedule for it, so the owner repeats the stop each week.
- **G22. The CI roles could not read the Docker Hub credential's metadata.** `scripts/ci-context.sh` runs
  `secrets-ready.sh` on `ecr-pullthroughcache/docker-hub`, but the roles' `SecretMetadataOnly` statement
  (`src/ci-stack.ts`) covered only `academorix/*`, so every job that builds the context (deploys, PR diff,
  drift) stopped with AccessDenied. Fixed on this branch in a separate commit (the ARN added, with a stack
  test); it must land on `main` and be deployed by step 2 before step 4.
