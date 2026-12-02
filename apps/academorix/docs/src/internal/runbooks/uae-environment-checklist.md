# UAE environment checklist (KS account, first-time setup)

The owner's complete, first-time setup of Academorix's AWS infrastructure in the KS account
**393764321955**, UAE region **me-central-1**, and the first deploy of production there:

- the CDK stacks in `infra/platform`: CI roles, security, upload scan, budgets, status page, registry, CI cache,
  and the ops tools (Chatwoot, Twenty, GlitchTip);
- the Encore environment **`production-aws`**: production runs only in AWS, and it never pauses.

**What stays as it is.** Dev and staging stay on Encore Cloud: the existing `staging` environment, with
made-up data only. `STAGING_ENCORE_ENV` stays unset. The owner deleted the old `staging-aws` on 18 Nov 2026
(its first deploy had failed on CloudFront; the account was clean afterwards). It is **recreated in step 11b as
a rehearsal**: deployed first, in this account and region, so the runbook is proven once before `production-aws`. It
serves no traffic. Moving staging itself to AWS is a short section at the end ("Later").

**The ops tools are deployed, proved, then paused** until they are needed (step 15). Core production is never
paused, and the Encore environments are never deleted.

This page is a checklist. It reuses the commands of the existing runbooks and adds no new mechanism:

- `apps/academorix/docs/src/internal/runbooks/infra-platform.md` (sections 1 to 11): the detail behind steps 1 to 10;
- `apps/academorix/docs/src/internal/runbooks/ops-integrations-uae.md`, `apps/academorix/docs/src/internal/runbooks/glitchtip-errors.md`: what the apps use the tools for;
- `apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md`: Encore secrets;
- `apps/academorix/docs/src/internal/runbooks/ci.md` "Production approval": how `/approve` works;
- code: `infra/platform/src/*.ts`, `infra/platform/scripts/*.sh`, `.github/workflows/infra-platform.yml`,
  `.github/workflows/backend.yml`.

> **Rules**
>
> 1. **An agent never applies any of this.** You run every step yourself, with the KS admin profile
>    `ks-admin`. Agents write and review the code; they never run `cdk`, `aws`, `encore secret set` or a
>    sync script against this account, and never comment on a `production-approval` issue.
> 2. **All personal data stays in the UAE (me-central-1).** Real academy data, including the Oryx import,
>    goes to production (`production-aws`, me-central-1) only. AI processing in the EU or the US is an allowed
>    exception; storage stays in the UAE. What sits or travels outside me-central-1:
>    - **Encore Cloud `staging` (and dev) is outside this account and outside the UAE rule: it must only
>      ever hold made-up data.** The repository disagrees about its region (Ireland in
>      `ops-integrations-uae.md` and ADR 0004; me-central-1 in `apps/academorix/docs/src/internal/runbooks/staging.md` and `runway.yaml`;
>      ADR 0046 calls it an open question): the owner confirms it in the Encore dashboard.
>    - Encore's own traces and logs of `production-aws`: where Encore stores them is not stated in the repository.
>      **Confirm it in Encore before production data moves to `production-aws`.**
>    - the status page in eu-west-1 (check results and its own VPC flow logs, no personal data), so it
>      survives a UAE outage;
>    - the budgets in us-east-1 (AWS Budgets lives there); they hold the alert email address as subscriber;
>    - Encore's public `brand-assets` bucket (`services/platform/files/src/modules/files/services/bucket.service.ts`) is served through
>      CloudFront's global edge (academy logos only; the bucket itself is in me-central-1).
> 3. **No secret values anywhere.** Values live in Infisical first. The repository's sync scripts copy them
>    to AWS or Encore through stdin, never printed. This page names secrets; it never shows a value. Never
>    type a value into `aws secretsmanager put-secret-value` or `encore secret set` by hand. Two exceptions, both
>    named where they happen: the CI cache tokens, generated in AWS and copied by hand (AWS console →
>    clipboard → Infisical, step 9, Gaps, G23), and the password you type at GlitchTip's hidden
>    `createsuperuser` prompt (step 8.3).
> 4. **Production is reached only through the GitHub production approval.** Every production deploy runs in
>    the GitHub Environment `production` and waits for your `/approve` on the issue
>    "Approve production: `<workflow>` `<sha>` `<what>`" (`approve-production.yml`; GitHub's own required
>    reviewers need Enterprise on this private repository). Two exceptions, both yours:
>    - the one-time bootstrap of the CI roles in step 2 (ADR 0044 §10): before it, no CI role exists to
>      deploy through the gate;
>    - right-sizing `production-aws` on Encore's Infrastructure page (step 11): a production change you make in the
>      Encore dashboard, outside the gate.

Every AWS command on this page starts with
`AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy`. Run commands from the repository root of your main
checkout, on an up-to-date, clean `main` (step 1).

## Cost summary

Monthly, US$, on-demand list prices read on 17 Nov 2026 with the AWS Price List API (details below).

| | Month (US$) |
| --- | --- |
| **(i)** `production-aws` right-sized + all the infrastructure, ops tools running | **about 590** (261.57 + 328.49) |
| **(ii)** `production-aws` right-sized + all the infrastructure, ops tools paused (step 15) | **about 390** (261.57 + 128.52) |
| (iii) the same at Encore's default sizes, for comparison: tools running / tools paused | about 1,382 / about 1,182 (1,053.69 + 328.49 / 128.52) |

**Recommendation: right-size `production-aws`** (step 11). Encore's defaults (a Multi-AZ `db.m5.large` and four
large cache nodes) cost about US$790 a month more for a pilot that needs neither.

(ii) still includes what can't pause: the ops NAT gateway (38.54 plus its address 3.65), the ops Valkey node
(11.56), the stopped database's storage and backups, and the ops keys, secrets and logs (Gaps, G18).

## Monthly cost, in detail

All prices are on-demand list prices in me-central-1 unless the row says otherwise (status page: eu-west-1;
CloudFront: its Middle East edge price). A month is 730 hours. **(A)** marks a usage figure that is an
assumption for light pilot traffic; every other quantity comes from the code. Prices exclude VAT and credits.
Rows are rounded to cents; subtotals and totals are computed from the unrounded rows, so a column of rounded
rows can differ from its total by a cent.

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
`AWSDataTransfer`, `AmazonRoute53`, `AmazonCloudFront` (usage types `ME-DataTransfer-Out-Bytes`,
`ME-Requests-Tier2-HTTPS`). Each row's unit price is the `pricePerUnit.USD` of the matching usage type (for
example `MEC1-Fargate-ARM-vCPU-Hours:perCPU`).

### (a) The infrastructure (`infra/platform`)

The lean profile (`src/config.ts`, the default), with the production ops tools on (`INFRA_OPS_PRODUCTION=true`),
the status page and CI cache running, staging ops tools off (`OPS_APPS_STAGING` unset) and
`AcademorixBedrockAccess` off (`INFRA_BEDROCK` unset).

**Ops tools, production** (`AcademorixOpsData-production`, `AcademorixOpsApps-production`)

| Resource | Unit price (US$) | Hours / quantity | Running (US$) | Paused (US$) |
| --- | --- | --- | --- | --- |
| Fargate ARM vCPU: chatwoot-web 1, chatwoot-worker 0.5, twenty-server 1, twenty-worker 0.5, glitchtip-web 0.5, cloudflared 0.25 = 3.75 vCPU | 0.04208 per vCPU-hour | 2,737.5 vCPU-h | 115.19 | 0 |
| Fargate ARM memory: 2 + 1 + 2 + 1 + 1 + 0.5 = 7.5 GB | 0.00464 per GB-hour | 5,475 GB-h | 25.40 | 0 |
| RDS PostgreSQL `db.t4g.medium`, Single-AZ | 0.076 per hour | 730 h | 55.48 | 0 (stopped) |
| RDS gp3 storage, 50 GB | 0.14 per GB-month | 50 GB | 7.00 | 7.00 |
| RDS and AWS Backup storage above the free allowance (paused: incl. the pause snapshot) | 0.1045 per GB-month | 20 GB (A) | 2.09 | 2.09 |
| ElastiCache Valkey `cache.t3.micro`, 1 node (can't be stopped) | 0.01584 per hour | 730 h | 11.56 | 11.56 |
| NAT gateway, 1 (can't be removed) | 0.0528 per hour | 730 h | 38.54 | 38.54 |
| NAT data processed | 0.0528 per GB | 20 GB (A) | 1.06 | 0 |
| Public IPv4 (the NAT gateway's address) | 0.005 per hour | 730 h | 3.65 | 3.65 |
| KMS keys (`academorix-ops-production`, `academorix-ops-apps-production`) | 1.00 per key | 2 | 2.00 | 2.00 |
| Secrets Manager entries (`academorix/ops/production/*`) | 0.40 per secret | 11 | 4.40 | 4.40 |
| CloudWatch Logs ingest (apps, VPC flow logs, RDS logs; paused: flow logs only) | 0.63 per GB | 5 GB / 0.5 GB (A) | 3.15 | 0.32 |
| CloudWatch Logs storage | 0.033 per GB-month | 10 GB (A) | 0.33 | 0.33 |
| CloudWatch alarms (DbCpuHigh, DbStorageLow, DbMemoryLow, CacheMemoryHigh) | 0.10 per alarm | 4 | 0.40 | 0.40 |
| S3 attachment buckets and access logs | 0.025 per GB-month | 5 GB (A) | 0.13 | 0.13 |
| Route 53 private hosted zone (the Cloud Map namespace `ops-production.internal`) | 0.50 per zone | 1 | 0.50 | 0.50 |
| **Subtotal** | | | **270.89** | **70.92** |

Before steps 9 and 10 the services run zero tasks with the database running: about 130.29 a month. That
figure still carries the NAT data and log-ingest rows, which vanish at zero tasks; strictly it is about 126.4
(the paused column above already drops the NAT data row and most of the log ingest).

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

**Upload scan** (`AcademorixUploadScan-production`; `AcademorixUploadScan-staging` is created too but protects
nothing while there is no `staging-aws`)

| Resource | Unit price (US$) | Hours / quantity | Month (US$) |
| --- | --- | --- | --- |
| GuardDuty Malware Protection for S3, objects above the first 1,000 a month (each upload is scanned twice: the `care-files` original and the scan copy) | 0.000242 per object | 3,000 (A) | 0.73 |
| GuardDuty Malware Protection for S3, data above the first 1 GB | 0.1005 per GB | 3 GB (A) | 0.30 |
| Scan-staging buckets (one-day lifecycle), IAM users, SSM parameters | about 0 | | 0.00 |
| **Subtotal** | | | **1.03** |

The free 1,000 objects and 1 GB a month last for the first 12 months of GuardDuty Malware Protection only.
After that the same usage costs 4,000 × 0.000242 + 4 GB × 0.1005 = **1.37** a month.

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

| (a) Infrastructure | Tools running (US$) | Tools paused (US$) |
| --- | --- | --- |
| Ops tools, production | 270.89 | 70.92 |
| Security | 20.08 | 20.08 |
| Upload scan | 1.03 | 1.03 |
| Registry | 0.80 | 0.80 |
| CI cache | 22.31 | 22.31 |
| Status page | 13.38 | 13.38 |
| Budgets, Bedrock user, CI roles | 0.00 | 0.00 |
| **Total** | **328.49** | **128.52** |

Not in the totals: any AWS Free Tier allowance or credits on the account (none is assumed; the CI cache's
data-out row is the one most likely to be covered); GuardDuty extra protection plans if AWS switches them on for a new
detector (RDS login monitoring would add about 1.03 per database vCPU a month after its free trial);
Bedrock model usage (its own budget, US$200); the staging ops tools (`OPS_APPS_STAGING=true`, about
US$200 more, ADR 0044).

### (b) Production on Encore: `production-aws`

**Where these figures come from.** The repository does not document what Encore creates in AWS (ADR 0044
only says "Encore provisions its own AWS resources"). So the inventory comes from two places:

- **Encore's public documentation**, read on 17 Nov 2026 through the Encore docs tool:
  `https://encore.dev/docs/platform/infrastructure/aws` (per environment: one VPC over two AZs with an
  Application Load Balancer, an Internet gateway and a NAT gateway; one RDS PostgreSQL server for all the
  app's databases, default `db.m5.large`, Multi-AZ, 10 GiB gp2, 7-day backups; ElastiCache "starts with
  `cache.m6g.large`" with Multi-AZ replication; SNS + SQS for Pub/Sub; S3, with CloudFront for public buckets;
  ECR; Secrets Manager; Fargate or EKS) and `https://encore.dev/docs/platform/infrastructure/kubernetes`
  ("Encore gives each service container a request of 1 vCPU and 2 GiB").
- **The app's own declarations in `services/`** (counted on this branch): 41 `SQLDatabase` declarations (one
  server, one logical database each), 2 cache clusters (`academorix`, `academorix-strict`), 3 buckets
  (`care-files`, `account-exports`, and the public `brand-assets`, which gets the CloudFront distribution),
  261 Pub/Sub subscriptions in non-test files, 86 `secret("…")` names, 88 cron jobs in non-test files (90 with the
  tests; no infrastructure: Encore calls them).

`cache.m6g.large` has **no ElastiCache node price in me-central-1** (the Price List shows only a
`SyncDurability` row for it). The default rows assume Encore uses `cache.m7g.large` (Redis OSS, US$0.1912 an
hour) instead. (A)

| Resource | Unit price (US$) | Quantity | Defaults (US$) | Right-sized (US$) |
| --- | --- | --- | --- | --- |
| RDS PostgreSQL: defaults `db.m5.large` Multi-AZ (0.434 per hour); right-sized `db.t4g.medium` Single-AZ (0.076 per hour) | see left | 730 h | 316.82 | 55.48 |
| RDS gp2 storage, 10 GB: Multi-AZ 0.2783, Single-AZ 0.1397 per GB-month | see left | 10 GB | 2.78 | 1.40 |
| ElastiCache: defaults 2 clusters × primary + replica = 4 × `cache.m7g.large` (A); right-sized 2 × `cache.t3.micro` Redis | 0.1912 / 0.0198 per node-hour | 2,920 / 1,460 node-h | 558.30 | 28.91 |
| Fargate vCPU: one task of 1 vCPU (A: x86, all services in one process, one task) | 0.0526 per vCPU-hour | 730 h | 38.40 | 38.40 |
| Fargate memory: 2 GB (A: x86) | 0.0058 per GB-hour | 1,460 GB-h | 8.47 | 8.47 |
| Application Load Balancer | 0.028224 per hour | 730 h | 20.60 | 20.60 |
| ALB capacity units | 0.00896 per LCU-hour | 0.5 LCU average (A) | 3.27 | 3.27 |
| Public IPv4: ALB in 2 AZs (A: two addresses) + NAT | 0.005 per hour | 3 × 730 h | 10.95 | 10.95 |
| NAT gateway, 1 (A: the docs say "a NAT Gateway") | 0.0528 per hour | 730 h | 38.54 | 38.54 |
| NAT data processed | 0.0528 per GB | 20 GB (A) | 1.06 | 1.06 |
| SQS receive calls: 261 subscriptions long-polling (20 s), about 3 calls a minute each (A; 264 with test files gave 15.26) | 0.44 per million | 34.3 million | 15.09 | 15.09 |
| Secrets Manager: one entry per declared secret (A) | 0.40 per secret | 86 | 34.40 | 34.40 |
| CloudWatch Logs ingest | 0.63 per GB | 5 GB (A) | 3.15 | 3.15 |
| ECR storage (app images) | 0.10 per GB-month | 2 GB (A) | 0.20 | 0.20 |
| Route 53 private hosted zone (service discovery) | 0.50 per zone | 1 (A) | 0.50 | 0.50 |
| CloudFront for the public `brand-assets` bucket (a small logo bucket): data out 0.11 per GB (first 10 TB, Middle East edge), HTTPS requests 0.012 per 10,000 | | 5 GB and 500,000 requests (A) | 1.15 | 1.15 |
| **`production-aws`, per month** | | | **1,053.69** | **261.57** |

`production-aws` never pauses, so this is its cost in both summary lines (i) and (ii). CloudFront's free tier (the Price
List's rows "First 1 TB of data transfer free each month" and "First 10 Million HTTP/S requests free each
month") would cover the CloudFront row at this size; the row is counted anyway.

### The earlier estimates, checked

- **"About US$334 a month with the tools running": confirmed, about US$328.** The difference is in the
  assumed usage rows (A), not the fixed prices. ADR 0044's table (about US$350) agrees within the pilot
  assumptions.
- **"About US$127 at the first deploy": not Encore's cost.** US$127 is the runbook's figure for the
  production ops stacks with **zero tasks** (`infra-platform.md` §3, "about US$127 a month idle"; read today:
  130.29, strictly about 126.4 at zero tasks). The first `production-aws` deploy adds about **US$262 a month** right-sized, or about **US$1,054** at
  Encore's defaults.

## Overview and run order

| Step | What | Where | Time | Run after |
| --- | --- | --- | --- | --- |
| 1 | Tools, clean checkout, account and region; open the CloudFront verification case | your Mac, AWS console | 15 min | — |
| 2 | CDK bootstrap with the permissions boundary | your Mac | 15 min | 1 |
| 3 | CI sign-in roles (GitHub OIDC): check | Infisical, your Mac | 10 min | 2 |
| 4 | Security baseline and alerts (the first CI deploy) | your Mac, GitHub | 45 min + your `/approve` | 3 |
| 5 | Upload virus scan (production scan user) | your Mac, AWS console, Infisical | 15 min | 4 |
| 6 | Budgets | your Mac | 5 min | 4 |
| 7 | Status page | your Mac | 10 min | 4 (runs only after 9 and 10) |
| 8.1, 8.2 | Ops database, then the Chatwoot, Twenty and GlitchTip apps | your Mac, GitHub | 60 min + your `/approve` | 4 |
| 8.3 | First logins | browser, your Mac | 30 min | **10** |
| 9 | Secrets: Infisical → AWS | Infisical, your Mac | 20 min | 4, 8.1 |
| 10 | Cloudflare tunnels and Access, then the access-ready flag | Cloudflare, your Mac, GitHub | 45 min + your `/approve` | 9 |
| 11 | GitHub, the Encore client and `production-aws` sizing | GitHub, Infisical, Encore | 20 min | — |
| 11b | Rehearsal: recreate `staging-aws`; the build lane deploys it first (CI, #968) | Encore, your Mac | 1.5 h | 1 (case resolved), 11, #968 landed |
| 12 | First deploy of `production-aws`, behind the approval | Infisical, your Mac, GitHub, Encore | 1.5 h + your `/approve` | 1 (case resolved), 5, 9, 11, **11b healthy** |
| 13 | Final checks | your Mac, browser | 20 min | all |
| 14 | End-to-end proof | your Mac, GitHub, browser | 90 min | 13 |
| 15 | Pause the ops tools until needed; resume | your Mac, GitHub | 30 min each way | 14 |

The status page and ops tools are created in steps 4 and 8 **with zero running tasks**. They start only after
their secrets are filled (step 9), their tunnels exist (step 10) and, for the ops tools, Cloudflare Access
protects them (step 10). That is why the first logins (8.3) come after step 10.

## Step 1. Tools, clean checkout, account and region

Time: 15 minutes · Profile: `ks-admin` · Region: me-central-1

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

**Open the CloudFront verification case now** (it can take days; step 12 needs it). A new AWS account must be
verified by AWS Support before it may create CloudFront distributions, and Encore creates one for the public
`brand-assets` bucket (Gaps, G26). Signed in to the console with the KS admin user:

1. <https://support.console.aws.amazon.com/support/home#/case/create> → **Account and billing**.
2. Service **Account**, category **Other Account Issues** (free on Basic support).
3. Subject: `Account verification needed for CloudFront`.
4. Description, for example: "Account 393764321955. We need to create one CloudFront distribution in front of
   a public S3 bucket in me-central-1 that holds academy brand assets (logos only). Please verify the account
   for CloudFront." If you already met the error, paste its text ("Your account must be verified before you
   can add new CloudFront resources …").
5. **Submit**. Keep the case number.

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
- The support case shows *Unassigned* or *Pending Amazon Action*; AWS answers by email.

**If it fails**

- `git status` lists changed files (the main checkout has local changes, for example to `pnpm-lock.yaml`):
  set those changes aside (`git stash`) or ask, before you switch or pull. Don't run the steps on a changed tree.
- `git ls-tree` prints nothing: the infrastructure code is not on `main` yet (Gaps, G1). Stop here; the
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
- The support form doesn't offer **Other Account Issues**: pick the closest account category under
  **Account and billing**; that type of case is free on every support plan.

## Step 2. CDK bootstrap with the repository's permissions boundary

Time: 15 minutes · Profile: `ks-admin` · Region: me-central-1 (the script also bootstraps CDK in eu-west-1
and us-east-1 for the status page and the budgets; no personal data goes there)

This is the one deploy outside the production gate (rule 4). Replace `<the address for infra alerts>` with the
real address before running (it is not a secret).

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
- Possibly `== reusing the existing GitHub OIDC provider …` (the video worker made one; its stack is RETIRED 27 Nov 2026,
  Vision runs on GCP, clean-up in `apps/academorix/docs/src/internal/runbooks/video-worker.md`).
- `== OIDC subject includes job_workflow_ref: ok` (the repository's subject is already customised).
- `== deploy AcademorixInfraCi`: CDK lists the IAM changes and asks for `y`. Read them (three roles named
  `academorix-infra-*`, all with the boundary; among their reads, `DockerHubCredentialMetadata` with `DescribeSecret` and `ListSecretVersionIds` on
  `secret:ecr-pullthroughcache/docker-hub` and `secret:ecr-pullthroughcache/docker-hub-??????` in me-central-1,
  and nothing that reads a secret's value) and answer `y`. The script ends with
  `Done. CI now deploys everything else`.

**If it fails**

- `These credentials are for account …`: the wrong profile; back to step 1.
- `Enable me-central-1 first`: step 1, region.
- `!! … role(s) above use our name prefixes without the boundary`: another CDK app's roles (until 27 Nov 2026 the
  video worker, `infra/video-analysis`, now RETIRED: Vision runs on GCP; if its roles still exist, the owner's
  clean-up in `apps/academorix/docs/src/internal/runbooks/video-worker.md` removes them). It does not stop this setup, but that app must set
  `"@aws-cdk/core:permissionsBoundary": { "name": "academorix-cdk-boundary" }` and redeploy
  (`infra-platform.md` §2). Ask for that change; don't edit the roles by hand.
- `!! The repository's OIDC subject does not include job_workflow_ref yet`: the setting was changed back; step 3.
- `cdk bootstrap` or `cdk deploy` stops with a CloudFormation error: copy the error (it holds no secret) and
  send it. Running the script again is safe.

## Step 3. CI sign-in roles (GitHub OIDC): check

Time: 10 minutes · Profile: `ks-admin` (the last line only) · Region: me-central-1

The repository's OIDC subject is **already customised**: `use_default` false, the immutable subject, the keys
`repo`, `context` and `job_workflow_ref`, prefix `repo:academorix@298895523/academorix-legacy@1394036842`. The
`PUT` in `infra-platform.md` §3 would change nothing; this step only checks.

**Infisical must already accept that subject. Check it now** (the CI vault signs in with the same token):

1. <https://eu.infisical.com> → your organization → **Access Control** → **Identities**.
2. Open the identity behind the repository variable `INFISICAL_IDENTITY_ID` → **Authentication** →
   **OIDC Auth**.
3. **Subject** must match the new form: the pattern
   `repo:academorix@298895523/academorix-legacy@1394036842:*`, or a bound claim
   (`repository` = `academorix/academorix-legacy`). If it is an exact old-style subject such as
   `…:ref:refs/heads/main`, **Edit** → set the pattern → **Save**.
4. Any other AWS role trusting this repository must also use the immutable prefix and pin its own workflow
   (`infra-platform.md` §3, item 2). Ask for that change now. (The video worker's `academorix-video-ci-*` roles are
   RETIRED 27 Nov 2026 with `infra/video-analysis`, Vision runs on GCP: delete them with the clean-up in
   `apps/academorix/docs/src/internal/runbooks/video-worker.md` rather than change them.)

```bash
gh api repos/academorix/academorix-legacy/actions/oidc/customization/sub
gh api repos/academorix/academorix-legacy/environments --jq '.environments[].name'
gh variable get PRODUCTION_APPROVERS --repo academorix/academorix-legacy
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws iam list-roles --query "Roles[?starts_with(RoleName, 'academorix-infra-')].RoleName" --output text
```

**What you should see**

- `use_default: false` and the keys `repo`, `context`, `job_workflow_ref`. If a subject prefix is shown, it is
  exactly `repo:academorix@298895523/academorix-legacy@1394036842`, the `DEFAULT_GITHUB_SUB_PREFIX` the roles
  trust (`infra/platform/src/config.ts`).
- The environments include `staging` and `production` (the infra workflow deploys in them).
- `PRODUCTION_APPROVERS` holds your GitHub login. Without it production never deploys.
- `academorix-infra-plan`, `academorix-infra-deploy-staging`, `academorix-infra-deploy-production`.

Deploy jobs then sign in with a subject like
`repo:academorix@298895523/academorix-legacy@1394036842:environment:production:job_workflow_ref:academorix/academorix-legacy/.github/workflows/infra-platform.yml@refs/heads/main`.
`infra/platform/scripts/oidc-subject.sh` runs inside CI only: every AWS job prints its claims in the step
"OIDC subject", so a mismatch shows at once. You don't run it.

**If it fails**

- The keys differ or `use_default` is `true`: run the `PUT` in `infra-platform.md` §3, after the Infisical
  check above.
- The subject prefix differs (owner or repository id changed): stop. The roles trust these ids; this needs a
  code change of `DEFAULT_GITHUB_SUB_PREFIX` and a new run of step 2.
- A CI run that reads the vault fails: the Infisical subject still names an old exact subject. Fix it there.
- `staging` or `production` missing: GitHub → **Settings** → **Environments** → **New environment** (exact
  name), then step 11.
- `PRODUCTION_APPROVERS` not found: GitHub → **Settings** → **Secrets and variables** → **Actions** →
  **Variables** → **New repository variable** → name `PRODUCTION_APPROVERS`, value your login → **Add variable**.

## Step 4. Security baseline and alerts (the first CI deploy)

Time: 45 minutes plus your `/approve` · Profile: `ks-admin` · Region: me-central-1

Nobody deploys stacks by hand: this step starts the `infra-platform` workflow, which deploys every default
stack. Before it runs, tell upload-scan discovery that `production-aws` has no buckets yet, or every job fails
(`scripts/discover-encore-buckets.sh` refuses an unscanned production bucket; Gaps, G8).

The CI role fix (`infra/platform/src/ci-stack.ts`: the statement `DockerHubCredentialMetadata`, in its last
form from the commit "allow the docker hub credential read before the secret exists") must be on `main` and
deployed by step 2. Without it every job stops in `ci-context.sh` (Gaps, G22).

Any `infra-platform` run that the merge to `main` started has failed (no CI roles and no pin yet). Ignore it
and start a new one.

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

- Jobs `test`, then `deploy staging` (`AcademorixUploadScan-staging`), then `approve production` opens the
  issue, labelled `production-approval` and assigned to you.
- After your `/approve`, `deploy production` deploys, in order: `AcademorixInfraCi`, `AcademorixSecurity`,
  `AcademorixBudgets`, `AcademorixRegistry`, `AcademorixUploadScan-production`, `AcademorixStatus`,
  `AcademorixCiCache`. The run summary lists each one as *deployed*. The ops stacks and
  `AcademorixBedrockAccess` are left out (step 8; the pilot has no Bedrock user).
- Block B prints `CREATE_COMPLETE`.
- An email "AWS Notification - Subscription Confirmation" for `academorix-infra-alerts`: click
  **Confirm subscription**. All alerts (root use, console login without MFA, IAM changes, GuardDuty findings,
  malware found, Config non-compliance, budgets, database alarms) come to this address.

**If it fails**

- "Configure AWS credentials" fails: step 3. Compare the job's "OIDC subject" output with the roles' trust.
- `::error::secrets-ready: ecr-pullthroughcache/docker-hub … AccessDenied`: an IAM problem; read the exact
  message. If the CI role fix (above) is not yet on `main` and deployed, this is expected: stop, the CI role
  fix must land first (Gaps, G22); then run step 2 again (it redeploys `AcademorixInfraCi`) and start a new
  run. If the fix is deployed, check in the IAM console that the three `academorix-infra-*` roles carry
  `DockerHubCredentialMetadata` with both ARNs and that the message names me-central-1 and the account
  393764321955; otherwise send the message.
- "no Encore production-aws bucket for 'care-files'": the SSM pin is missing or misspelled; run block A's first
  command again.
- A stack says "already exists": a leftover from step 1.
- A GuardDuty detector, Access Analyzer, Config recorder or trail conflict: run step 2 again (it records the
  existing one in `/academorix/infra/security/<flag>`), then start a new run.
- `approve production` fails: `/deny`, no answer in 24 hours, or `PRODUCTION_APPROVERS` empty. Start a new run.
- One stack failed: the others still deploy; the summary names the failed one. Send its error.

## Step 5. Upload virus scan (production scan user)

Time: 15 minutes · Profile: `ks-admin` · Region: me-central-1

`AcademorixUploadScan-production` holds the scan-staging bucket `academorix-scan-prod-aws`, GuardDuty Malware
Protection on it and on `production-aws`'s `care-files` bucket (once Encore has made it, step 12), the threat alert,
and the IAM user `academorix-files-scanner-prod-aws` without a key. You make the key and give it to `production-aws`.
(`AcademorixUploadScan-staging` exists too but protects nothing while there is no `staging-aws`; leave its user
without a key.)

1. AWS console → **IAM** → **Users** → `academorix-files-scanner-prod-aws` → **Security credentials** →
   **Create access key** → *Application running outside AWS* → **Create access key** → copy both values once.
2. <https://eu.infisical.com> → project **academorix-legacy** → environment **Production** → folder
   `/services/backend` → set `ScanAwsAccessKeyId` and `ScanAwsSecretAccessKey`.
3. Run:

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws cloudformation describe-stacks --region me-central-1 \
  --stack-name AcademorixUploadScan-production --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output text
pnpm academorix secrets sync-to-encore prod env=production-aws ScanAwsAccessKeyId ScanAwsSecretAccessKey
```

**What you should see**

- `ScanStagingBucket academorix-scan-prod-aws`, `ScanUserName academorix-files-scanner-prod-aws`,
  `ProtectedEncoreBuckets none` (until step 12).
- The sync names the two secrets it set for `production-aws`, without values.

Rotate the key every 90 days (`infra-platform.md` §7).

**If it fails**

- `Stack … does not exist`: step 4 did not finish. Look at its run summary.
- The sync says `encore CLI not found` or asks you to sign in: install the Encore CLI and run `encore auth login`.
- The sync says the app has no id, or Infisical is not reachable: run it from the root of your main checkout
  (it holds `.infisical.json`) after `infisical login`.
- Later, `ProtectedEncoreBuckets` stays `none` or the parameter says `none-discovered` after step 12: discovery
  found no bucket (it skips names starting with `academorix-` and needs `production-aws` in the bucket's name or
  tags). Pin the bucket name (`infra-platform.md` §6), as step 12 says.

## Step 6. Budgets

Time: 5 minutes · Profile: `ks-admin` · Region: us-east-1 (AWS Budgets lives there; it holds the alert address)

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws budgets describe-budgets --region us-east-1 \
  --account-id 393764321955 --query 'Budgets[].[BudgetName,BudgetLimit.Amount]' --output text
```

**What you should see** (the defaults in `infra/platform/src/config.ts`, US$ a month):
`academorix-account 1500`, `academorix-ops-apps 600`, `academorix-security 60`, `academorix-upload-scan 40`,
`academorix-status 40`, `academorix-ci-cache 40`, `academorix-bedrock 200`.
Each emails the alert address at 50, 80 and 100% of actual spend and at 100% of the forecast. Summary line (i)
(about US$590) sits well under the account budget. Encore's default sizes (iii), about US$1,382 with the tools
running, are under the US$1,500 budget but above its 80% alert (US$1,200), with about US$118 of room: any
extra cost raises the 100% alerts.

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
- The CRM and Errors checks (`/healthz`, `/_health/`) sit behind Cloudflare Access (step 10): an unauthenticated
  check reaches Access's login, not the app, so they stay green whatever the apps do. They prove Access is up,
  not the app. The Support check (`/api`) reaches the app only once step 8.3 narrows Access on that host.
- Gatus emails the alert address after 3 failed checks in a row; Slack too if `STATUS_SLACK_WEBHOOK_URL` is set.

**If it fails**

- Still `0 0` after step 10: one of the two secrets is still the placeholder. Run step 9's sync again, then
  **Actions** → *infra-platform* → **Run workflow** → `deploy` and approve.
- `1 0` or tasks restarting: AWS console → **eu-west-1** → **ECS** → cluster `academorix-status` → service
  `gatus` → **Logs**. Send the error.

## Step 8. Ops tools: database, then Chatwoot, Twenty and GlitchTip, then first logins

The production ops tools are off by default. They cost about US$130 a month idle, about US$271 running, and
about US$71 paused (cost table (a)). Deploy them, log in, prove them (step 14), then pause them (step 15).

### 8.1 The ops database (`AcademorixOpsData-production`)

Time: 60 minutes (the database takes about 20) plus your `/approve` · Profile: `ks-admin` · Region: me-central-1

The repository variable `INFRA_OPS_PRODUCTION=true` keeps the two ops stacks in every later deploy; a one-off
`ops=true` input is not sticky.

**A. Start**

```bash
gh variable set INFRA_OPS_PRODUCTION --repo academorix/academorix-legacy --body true
gh workflow run infra-platform.yml --repo academorix/academorix-legacy --ref main -f action=deploy -f ops=true
```

When the issue "Approve production: infra-platform `<sha>` …" opens, read it and comment exactly `/approve`.

**B. After the run is green**

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds describe-db-instances --region me-central-1 \
  --db-instance-identifier academorix-ops-production \
  --query 'DBInstances[0].[DBInstanceStatus,DBInstanceClass,MultiAZ,StorageEncrypted]' --output text
```

**What you should see**

- The run deploys `AcademorixOpsData-production`, then `AcademorixOpsApps-production`, between
  `AcademorixUploadScan-production` and `AcademorixStatus`.
- Block B prints `available db.t4g.medium False True`: PostgreSQL 17, single-AZ (lean), encrypted, in isolated
  subnets.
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
3. **GlitchTip**, `https://errors.academorix.com`: registration is off, so make the admin from the task. The
   command asks for an email and then a password at a hidden prompt: paste it from your password manager
   there. This is the one place on this page where a secret is typed into a terminal.

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ecs execute-command --region me-central-1 \
  --cluster academorix-ops-production --container glitchtip --interactive \
  --task "$(AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ecs list-tasks --region me-central-1 --cluster academorix-ops-production --service-name glitchtip-web --query 'taskArns[0]' --output text)" \
  --command "./manage.py createsuperuser"
```

Then sign in → avatar → **Profile** → **Two-factor authentication** → add a TOTP app → save the recovery codes
in your password manager. Create the organization and the projects as `glitchtip-errors.md` says.

**What you should see:** each app shows its admin screen behind the Cloudflare Access login;
`createsuperuser` asks for an email and a password and answers `Superuser created successfully.`

**If it fails**

- `execute-command` says the Session Manager plugin is missing: `brew install --cask session-manager-plugin`.
- `--task` is empty or `None`: the `glitchtip-web` service runs no task yet (step 8.2 shows `0 0`); finish
  step 10 first.
- `createsuperuser` cannot reach the database: the exec shell does not have the `DATABASE_URL` the task's start
  command builds (Gaps, G7). Send the error; don't work around it by putting a password in a command.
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
3. From the root of your main checkout (it holds `.infisical.json`; run `infisical login` first if asked):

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

**CI cache tokens (AWS → Infisical; no script does this, Gaps, G23).** The read and write tokens are generated
in AWS. Copy them by hand, one at a time, without pasting them anywhere else:

1. AWS console → **me-central-1** → **Secrets Manager** → `academorix/ci-cache/turbo-token-read` → **Retrieve
   secret value** → copy.
2. <https://eu.infisical.com> → project **academorix-legacy** → **Secrets** → environment **Staging** → folder
   `/ci` (the folder `.github/actions/vault-secrets` reads) → **Add secret** → `TURBO_TOKEN_READ` → paste →
   **Save**. In the same folder add `TURBO_API` = `https://turbo-cache.academorix.com` and `TURBO_TEAM` =
   `academorix` (not secret).
3. The write token: the same from `academorix/ci-cache/turbo-token-write`, saved as `TURBO_TOKEN_WRITE` in a
   folder only push jobs on `main` / `integrate/*` can read (for example `/ci/cache-write`, its machine
   identity's OIDC subject bound to those refs), with `TURBO_API_WRITE` =
   `https://turbo-cache-write.academorix.com` (`infra-platform.md` §10). Never in `/ci` itself: pull-request jobs
   read `/ci`.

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
**Next** → **Published application routes** (older dashboards: **Public hostnames**) → add each row.
Cloudflare creates the proxied DNS records itself.

| Tunnel | Infisical name | Hostname | Service |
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
- `support.academorix.com`: the whole host until step 8.3 is done; then edit the application's paths to
  `/app/*` and `/super_admin/*` so the chat widget and the email channel keep working.
- `errors.academorix.com`: the whole host, then a **second** application for the SDK ingest paths: **Add an
  application** → **Self-hosted** → name `glitchtip-ingest` → domain `errors.academorix.com`, path
  `api/*/envelope/`; **Add domain** twice more for the paths `api/*/store/` and `api/*/security/` → policy
  action **Bypass**, include **Everyone** → **Save**. The more specific paths win, so apps can send errors
  without a browser login.
- `turbo-cache*.academorix.com`: no Access (the tokens protect them).

The status page's CRM and Errors checks (`gatus.yaml`) run without a login, so they meet Access, not the app
(step 7). This page does not add a Bypass for their health paths, because that would expose them to the
internet; so those two checks show only that Access is up (Gaps, G27).

**Rate limit.** Cloudflare → `academorix.com` → **Security** → **WAF** → **Rate limiting rules** →
**Create rule**:

- **On a paid plan** (Pro or higher): name `chatwoot-sign-in`; when *URI Path* equals `/auth/sign_in` and
  *Hostname* equals `support.academorix.com` and *Request Method* equals `POST`; same IP; 10 requests per
  1 minute; **Block** for 10 minutes → **Deploy**. The same rule for `/super_admin/sign_in`.
- **On the Free plan** (one rule, 10-second period, 10-second block; Gaps, G25): one rule `chatwoot-sign-in`
  whose expression covers both paths (*URI Path* equals `/auth/sign_in` **or** `/super_admin/sign_in`, and
  *Hostname* equals `support.academorix.com`, and *Request Method* equals `POST`); same IP; 3 requests per
  10 seconds; **Block** → **Deploy**. Chatwoot's own limits (5 tries per IP per 5 minutes, 10 per email per
  15 minutes) apply behind it.

**Then copy the tokens, tell the pipeline Access is on, and deploy.**

**A. Start**

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy bash infra/platform/scripts/sync-secrets.sh \
  OPS_TUNNEL_TOKEN STATUS_TUNNEL_TOKEN CI_CACHE_TUNNEL_TOKEN
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ssm put-parameter --region me-central-1 \
  --name /academorix/infra/production/access-ready --type String --value true --overwrite
gh workflow run infra-platform.yml --repo academorix/academorix-legacy --ref main -f action=deploy
```

When the issue "Approve production: infra-platform `<sha>` …" opens, read it and comment exactly `/approve`.

**B. After the run is green**

```bash
curl -sS -o /dev/null -w '%{http_code} support\n' https://support.academorix.com/
curl -sS -o /dev/null -w '%{http_code} errors ingest\n' -X POST https://errors.academorix.com/api/1/envelope/
curl -sS -o /dev/null -w '%{http_code} status\n' https://status.academorix.com/
```

**What you should see**

- Block A: three `set …` lines from the sync (no values).
- Each tunnel shows **Healthy** in Zero Trust → **Networks** → **Tunnels**; step 7 and step 8.2 show `1 1`.
- `302 support` (Cloudflare Access sends you to its login), an answer from GlitchTip itself for the ingest
  path (a `4xx` such as `400` or `403`, not a `302` to the Access login), and `200 status`.
- Then do step 8.3.

**If it fails**

- A tunnel stays **Inactive**: its token is still the placeholder (sync again) or the task did not restart
  (run the workflow with **restart** ticked: **Actions** → *infra-platform* → **Run workflow** → `deploy`,
  `restart` → approve).
- `502` on a host: the tunnel runs but the service is not up yet (health checks allow 5 minutes), or the
  route's service has a typo. Compare it with the table.
- `302` on the ingest path: the Bypass application is missing or its paths don't match.
- `200` on `support.` or `crm.` without a login: Access is not on that host. Fix it before anyone else visits.

## Step 11. GitHub, the Encore client and `production-aws` sizing

Time: 20 minutes · Profile: none (GitHub, Infisical, Encore) · Region: —

**How the code does it.** There is no GitHub Environment named `production-aws`: that is the **Encore** environment.
`.github/workflows/backend.yml` rolls out production from the GitHub Environment `production` (Run workflow with
`env` = `prod`, after `/approve`); the repository variable `PROD_ENCORE_ENV` chooses the Encore environment
(`prod` on Encore Cloud while unset, `production-aws` once set). Staging keeps rolling out from the GitHub Environment
`staging` to Encore Cloud `staging`; `STAGING_ENCORE_ENV` stays unset.

| Where | Name | Kind | Value / note |
| --- | --- | --- | --- |
| Environment `production` | `ENCORE_CLIENT_ID`, `ENCORE_CLIENT_SECRET` | secrets | from Infisical `/ci`, Production, by its GitHub sync only |
| Environment `production` | deployment branches | rule | `main` only |
| Repository | `PRODUCTION_APPROVERS` | variable | your GitHub login (step 3) |
| Repository | `PROD_ENCORE_ENV` | variable | `production-aws`, set in step 12 (this makes `production-aws` the production target) |
| Repository | `INFRA_OPS_PRODUCTION` | variable | `true` (step 8.1) |
| Repository | `STAGING_ENCORE_ENV`, `OPS_APPS_STAGING`, `INFRA_PROFILE`, `INFRA_BEDROCK` | variables | leave unset |

**Clicks.**

1. GitHub → `academorix/academorix-legacy` → **Settings** → **Environments** → `production` →
   **Deployment branches and tags** → **Selected branches and tags** → **Add deployment branch or tag rule** →
   `main` → **Add rule**.
2. Production secrets come **only** from Infisical's GitHub sync, never typed into GitHub: <https://eu.infisical.com>
   → project **academorix-legacy** → **Integrations** → the GitHub sync whose source is environment
   **Production**, path `/ci` and whose destination is repository `academorix/academorix-legacy`, scope
   **Environment** `production` (if there is none: **Add integration** → **GitHub** → those values → **Create**) →
   **Sync now**. `ENCORE_CLIENT_ID` and `ENCORE_CLIENT_SECRET` must be in Infisical `/ci` Production first.
   If someone added them in GitHub by hand earlier, delete those two there after the sync (GitHub →
   **Environments** → `production` → **Environment secrets** → the secret → **Remove**) and run **Sync now** again.
3. Encore: <https://app.encore.dev> → app `academorix-xt52` → **Settings** → **OAuth Clients**: the client whose
   id is in Infisical `/ci` must be allowed to deploy `production-aws`. **Settings** → **Git**: automatic deploys stay
   off for `production-aws` (CI is the only path, `backend.yml` header).
4. **Right-size `production-aws`** (a production change outside the gate, rule 4): Encore → `academorix-xt52` →
   **Environments** → `production-aws` → **Infrastructure** → database: instance class `db.t4g.medium`, Multi-AZ off;
   caches: node type `cache.t3.micro`, no replica. Save. Also note the compute (Fargate or EKS) and the
   database kind (RDS or Aurora), which were fixed when the environment was made.

```bash
gh api repos/academorix/academorix-legacy/environments/production --jq '{name, deployment_branch_policy}'
gh secret list --repo academorix/academorix-legacy --env production
gh variable list --repo academorix/academorix-legacy
```

**What you should see**

- `production` with a branch policy; `ENCORE_CLIENT_ID` and `ENCORE_CLIENT_SECRET` in its secret list (names
  and dates only), their dates the time of the Infisical sync; `PRODUCTION_APPROVERS` and
  `INFRA_OPS_PRODUCTION` in the variables, and no `PROD_ENCORE_ENV` or `STAGING_ENCORE_ENV` yet.
- Encore OAuth client: the client is listed under **OAuth Clients** with access to the app's environments
  including `production-aws`; the proof is step 12, where the rollout is accepted (a `rollout roll_…` line) instead
  of an authorisation error.
- Encore sizing: the `production-aws` Infrastructure page shows `db.t4g.medium`, Multi-AZ off, and `cache.t3.micro`
  with one node per cache cluster, all in `me-central-1`. If the page offers the change only after the first
  deploy, make it right after step 12 and check again.

**If it fails:** `HTTP 404` for `production`: create it (**Settings** → **Environments** → **New environment**).
A secret missing after **Sync now**: the Infisical integration points at another environment or scope; fix
its destination. Encore refuses `cache.t3.micro`: pick the smallest node type it offers in me-central-1 and note
it.

## Step 11b. Rehearsal: recreate `staging-aws` and deploy it first

Time: 1.5 hours · Profile: none, then `ks-admin` (the check) · Region: me-central-1

Why: the same account, the same region and the same CloudFront verification as `production-aws`. If anything in the
first Encore deploy into this account fails, it fails here, on an environment with no traffic, before
production. Order (lead and owner, 18 Nov 2026): **`staging-aws` first; `production-aws` (step 12) only once
`staging-aws` is healthy.** Run it only after the AWS Support case from step 1 is resolved.

**A. Recreate it (Encore dashboard, about 5 minutes):**
1. app.encore.dev → **academorix-xt52** → **Environments** → **Create environment**.
2. Name `staging-aws`, type **Development**, cloud **Amazon Web Services**, the KS account connection, region
   **me-central-1**.
   *Why Development and not Production:* in your own AWS account the two types build the same thing.
   Encore's docs say "Both environment types offer the same infrastructure options when deployed using your own
   cloud account" ([environments](https://encore.dev/docs/platform/deploy/environments#environment-types)).
   The AWS page lists one set of defaults for every environment, with no difference by type: VPC across two
   zones, NAT gateway, load balancer, Fargate, RDS with Multi-AZ, 7-day backups, encryption at rest, deletion
   protection, ElastiCache Multi-AZ, SQS/SNS, S3, and CloudFront for public buckets
   ([AWS infrastructure](https://encore.dev/docs/platform/infrastructure/aws)). So every resource that could fail
   on the first deploy, CloudFront included, is created here exactly as for `production-aws`, at the step-11 sizes.
   What the type does change is the app, not the infrastructure:
   - secret values are kept per type;
   - `services/platform/service-kit/env-config.ts` gives a Production-type environment the production values;
   - the fake providers are allowed only in Development.
   A Production-type rehearsal would therefore read the production secrets and point a test environment at the
   live providers. So the rehearsal stays Development. It does not prove the production secrets or values;
   step 12 checks those on `production-aws`.
3. Before any deploy, open its **Infrastructure** page and pick the small sizes, as for `production-aws` (step 11).
4. Do **not** set `STAGING_ENCORE_ENV`: that variable would move the staging frontends to it.

**B. Deploy it (CI only; nothing for you to type):** tell the build lane "11b A done". The build lane starts
the backend workflow with **env `staging-aws`** (#968; the runway's `staging-aws` entry in `services/runway.yaml`
names this trigger). The run deploys whatever branch it is started from, so it is started from the launch base
(or from `main` once #905 has merged), never from a lane branch. That rolls out to `staging-aws` alone; `staging`
and the frontends do not move. The provider smoke test uses only the environment's own Encore address, and only
after its `/health` reports the commit just rolled out. No deploy by hand: not from a terminal and not from the Encore
dashboard (the owner's rule, 18 Nov). If the run fails, the build lane fixes the pipeline and runs it again.

**What you should see:** the deploy ends **Success**, and the Infrastructure page shows compute, the database,
the caches, the buckets and the CloudFront distribution with no red "Last change failed" box. The health URL
answers:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://staging-aws-academorix-xt52.encr.app/identity/status
```

Expect `200`. Then check it in the account (read only):

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws --region me-central-1 ecs list-clusters --query 'clusterArns' --output text
```

Expect one cluster named `academorix-xt52-staging-aws-…`.

**If it fails:**
- "Your account must be verified before you can add new CloudFront resources": the step 1 case is not resolved
  yet. Wait for AWS, then deploy again.
- Any other failed resource: copy the red box's message to the build lane. Do not start step 12 until this step
  is green.

**Afterwards:** `staging-aws` costs about US$262 a month while it runs, right-sized (table (b)). Once
`production-aws` is healthy, the owner decides whether it stays as the AWS staging or is deleted again.

## Step 12. First deploy of `production-aws`, behind the production approval

Time: 1.5 hours plus your `/approve` · Profile: none, then `ks-admin` (blocks C and D) · Region: me-central-1

`production-aws` (Production) already exists in Encore, in this account and region, but has never been deployed
(`cbc6fc6270:docs/history/HANDOVER.md` §5.1). The first deploy makes Encore create everything in cost table (b), including the
CloudFront distribution for `brand-assets`: **the AWS Support case from step 1 must be resolved first.**

**Warning:** `PROD_ENCORE_ENV=production-aws` makes `production-aws` the target of **every** production backend deploy from
now on. `api.academorix.com` keeps pointing at Encore Cloud `prod` until you move it, and no script copies
production data (Gaps, G12). Every declared secret needs a value in `production-aws` (Encore refuses to provision
otherwise); an empty value in Infisical means "provider off" and is synced too.

**A. Check and sync the secrets first** (nothing starts yet). `check-secrets.sh` always exits 0 and the sync does
not fail on a missing name, so read both outputs; the sync alone stops with an error on a conflict or a refusal.

```bash
pnpm academorix secrets check-secrets prod
pnpm academorix secrets sync-to-encore prod env=production-aws
```

Go on only when `check-secrets.sh` printed no `MISSING` and no `WRONG` line, and the sync's last lines read
`done: … 0 conflicts, 0 failed, 0 missing`.

**B. Start** (only after A is clean)

```bash
gh variable set PROD_ENCORE_ENV --repo academorix/academorix-legacy --body production-aws
gh workflow run backend.yml --repo academorix/academorix-legacy --ref main -f env=prod
```

When the issue "Approve production: backend `<sha>` backend → Encore prod" opens, read it and comment exactly
`/approve`.

**C. After the run is green**

```bash
curl -fsS https://production-aws-academorix-xt52.encr.app/health
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws s3api list-buckets --query "Buckets[?contains(Name,'care-files')].Name" --output text
```

**D. Only when C's health check answered 200 and C listed a `production-aws` `care-files` bucket**: remove step 4's
`none` pin so discovery protects it, then deploy the infrastructure once more.

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ssm delete-parameter --region me-central-1 \
  --name /academorix/infra/production/encore-upload-buckets
gh workflow run infra-platform.yml --repo academorix/academorix-legacy --ref main -f action=deploy
```

Approve that run's issue too.

**What you should see**

- Block A: `check-secrets.sh` prints `OK` or `EMPTY` per name, no `MISSING` and no `WRONG`. The sync lists the
  names it set for `production-aws`, without values, and ends `0 conflicts, 0 failed, 0 missing`.
- The `backend` run: the Encore test shards, `approve production`, then `deploy prod (Encore, skip_tests)`.
  **Open that job and confirm the step "Roll out `<sha>` to Encore production-aws" ran** and printed
  `rollout roll_… → https://app.encore.dev/academorix-xt52/envs/production-aws/deploys/…`, then build, infra and deploy
  states until `completed / success`. A green job that only printed
  `ENCORE_CLIENT_ID / ENCORE_CLIENT_SECRET not set …` deployed nothing (step 11).
- Block C: `/health` answers 200, and the bucket list includes a `care-files` bucket whose name contains
  `production-aws`.
- After D's approved run: `/academorix/infra/production/protected-upload-buckets` names that bucket.

**If it fails**

- `MISSING` or `WRONG` from `check-secrets.sh`: fix the name in Infisical (`/services/backend`, Production);
  empty is allowed. Then run block A again. Don't start block B.
- `conflict NAME` or `fail NAME` from the sync: the name shares a value group with another environment (or
  Encore refused it). Split it per `encore secret list NAME` (the line prints the group id), then run the sync
  again. Don't start block B until the sync ends clean.
- The rollout's infra phase fails with `AccessDenied: Your account must be verified before you can add new
  CloudFront resources … contact AWS Support` (`CreateDistributionWithTags`, 403): the account is not yet
  verified for CloudFront (Gaps, G26). Open or update the support case from step 1 with that error text, wait
  for AWS's answer, then run block B's `gh workflow run` line again and approve.
- The rollout ends with an infra error about a secret: a declared secret has no value in `production-aws`. Sync it.
- `PROD_ENCORE_ENV=…: production is production-aws only`: a typo in the variable (production-gcp is no longer an option: owner, 1 Dec, no GCP rolls; ACA-3073).
- `approve-production` fails: `/deny`, timeout or `PRODUCTION_APPROVERS` (step 3). Start the run again.
- The rollout ends in another Encore infrastructure error (quota, instance class not offered in me-central-1):
  open the deploy link, copy the error and send it.
- After D, `protected-upload-buckets` says `none-discovered`, or the run says no bucket was found: discovery
  skips names starting with `academorix-` and needs `production-aws` in the bucket's name or tags
  (`discover-encore-buckets.sh`). Pin the bucket name instead (`infra-platform.md` §6): put the name from block C
  into `/academorix/infra/production/encore-upload-buckets` and run D's workflow line again.
- "several buckets match": pin the right one the same way.
- To stop production deploys going to `production-aws`: `gh variable delete PROD_ENCORE_ENV --repo
  academorix/academorix-legacy`; production goes back to Encore Cloud `prod`.

## Step 13. Final checks

Time: 20 minutes · Profile: `ks-admin` · Regions: me-central-1, eu-west-1, us-east-1

**A. Start**

```bash
gh workflow run infra-platform.yml --repo academorix/academorix-legacy --ref main -f action=drift
```

**B. After the run is green**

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
gh issue list --repo academorix/academorix-legacy --label infra-drift --state open
```

**What you should see:** every stack `CREATE_COMPLETE` or `UPDATE_COMPLETE`; the drift run's summary lists
every deployed stack `IN_SYNC` and the three default-off stacks as "not deployed" (`AcademorixBedrockAccess`,
`AcademorixOpsData-staging`, `AcademorixOpsApps-staging`); the protected-buckets parameter names `production-aws`'s
`care-files` bucket; no open `infra-drift` issue.

Tick each line:

- [ ] Alerts: the SNS subscription is confirmed.
- [ ] Security: GuardDuty, Access Analyzer, AWS Config and the trail `academorix-account-trail` are on (or the
      account's existing ones were kept, step 2).
- [ ] Budgets: eight budgets listed (step 6).
- [ ] Status: `https://status.academorix.com` answers and the checks are green (the CRM and Errors checks prove
      only that Access is up, step 7).
- [ ] Ops tools: `support.`, `crm.` and `errors.academorix.com` ask for the Cloudflare Access login; each has
      one admin (you) with two-factor on; Access on `support.` is narrowed to `/app/*` and `/super_admin/*`.
- [ ] Backups: AWS Backup vault `academorix-ops-production` shows a recovery point after the first night.
- [ ] Secrets: every owner-filled entry returns `true` from `secrets-ready.sh`. No secret was typed in a
      terminal or a file, except the password at GlitchTip's hidden `createsuperuser` prompt (step 8.3).
- [ ] Encore: `production-aws` answers `/health` with 200 and its Infrastructure page shows the right sizes, in
      me-central-1. Encore Cloud `staging` is unchanged.
- [ ] Production: the last backend and infra production deploys each have an approved "Approve production"
      issue.
- [ ] Cost: after a week, Billing → **Cost Explorer**, grouped by the tag `component`, roughly matches table
      (a), and the `production-aws` resources roughly match table (b), right-sized.

**If it fails:** a stack in `*_FAILED` or `ROLLBACK_*`: open the run that deployed it and send its error. A
`DRIFTED` stack or an open `infra-drift` issue: someone changed a resource by hand; undo it in the console or
ask for the change in code (`infra-platform.md` §11).

## Step 14. End-to-end proof

Time: 90 minutes · Profile: `ks-admin` (the alarm line only) · Region: me-central-1

Run this once after step 13, to prove every link before the ops tools pause (step 15). What runs where:

- **CI sign-in and infra state:** step 13's drift run (read-only plan role).
- **The deploy path:** `backend.yml` with `env=staging` and `skip-tests`, a redeploy to Encore Cloud `staging`
  as today, which also runs its "Provider smoke test (staging)" step. Production's deploy path was proved in
  step 12.
- **The smoke suite** (`apps/e2e/src/__tests__/smoke`, `apps/academorix/docs/src/internal/standards/release-smoke-checklist.md`) runs from your Mac
  against **Encore Cloud staging**, with demo-world accounts (`apps/academorix/docs/src/internal/standards/demo-accounts.md`). No workflow runs it
  (Gaps, G16).
- **Production (`production-aws`): read-only checks only:** `/health` and `packages/academorix/cli/src/core/scripts/deploy/provider-smoke.script.mjs` (two
  requests, no writes, no credentials). No demo data and no smoke tests touch production.
- **Runway** (`packages/academorix/cli/src/core/scripts/runway`): report only, it deploys nothing. It is on the branch
  `backup/feat--deploy-units-2026-11-16`, not on `main` (Gaps, G15); run its lines once it has landed.

**A. Start**

```bash
gh workflow run backend.yml --repo academorix/academorix-legacy --ref main -f env=staging -f skip-tests=true
```

**B. After the run is green**

```bash
pnpm academorix deploy seed-env staging
export SMOKE_WEB_URL=https://staging.academorix.com SMOKE_CONSOLE_URL=https://staging.console.academorix.com SMOKE_API_URL=https://staging.api.academorix.com
export SMOKE_USER_EMAIL=reem@elite.academy SMOKE_COACH_EMAIL=omar@elite.academy SMOKE_ACADEMY="Elite Sports Academy"
export SMOKE_USER_PASSWORD="$(infisical secrets get DemoAccountPassword --env staging --path /services/backend --plain --silent)"
export SMOKE_COACH_PASSWORD="$SMOKE_USER_PASSWORD"
pnpm --filter @academorix/e2e exec playwright install chromium
pnpm --filter @academorix/e2e smoke:staging
unset SMOKE_USER_PASSWORD SMOKE_COACH_PASSWORD
curl -fsS https://production-aws-academorix-xt52.encr.app/health
API_URL=https://production-aws-academorix-xt52.encr.app pnpm academorix deploy provider-smoke
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws cloudwatch set-alarm-state --region me-central-1 \
  --alarm-name academorix-security-RootUsage --state-value ALARM --state-reason "end-to-end check, not a real event"
pnpm academorix runway check
pnpm academorix runway explain backend --env production-aws
pnpm academorix ci last-deployed-sha --workflow backend.yml --ref main --head "$(git rev-parse origin/main)" \
  --fallback "$(git rev-parse origin/main~1)"
```

Then, by hand:

1. **Upload scan:** upload a file with the EICAR test string through an app that talks to `production-aws`. Until
   `api.academorix.com` points at `production-aws` no app does (Gaps, G24); until then check AWS console →
   me-central-1 → **GuardDuty** → **Malware Protection for S3**: both protected buckets show status *Active*.
   Once an app talks to `production-aws`: the upload shows "Failed the virus scan" within about two minutes and the
   alert email arrives.
2. **Status page:** `https://status.academorix.com` shows the checks green (the CRM and Errors checks prove only
   that Access is up, step 7; judge those two apps by item 3).
3. **Tools:** sign in to `support.`, `crm.` and `errors.academorix.com` through Cloudflare Access with your
   two-factor (step 8.3).
4. **Crash report:** with the console's DSN pointing at GlitchTip (`glitchtip-errors.md` steps 1 to 6), open
   the staging console, and in the browser's developer console run
   `setTimeout(() => { throw new Error("glitchtip check") })`. The event arrives in the GlitchTip project
   `academorix-console` within a minute.
5. **Budget alert:** it can't be forced from here (see "If it fails").

**What you should see (green)**

- `backend` run: `deploy staging (Encore, skip_tests)` ends `completed / success` for Encore `staging` (its
  "Roll out …" step printed a `rollout …` line), and "Provider smoke test (staging)" is green.
- `seed-env.sh`: the run is queued, then finishes with its coverage lines and no error.
- Playwright: every test `passed`, `0 failed`; the `@mutating` tests are skipped (they run only with
  `SMOKE_ALLOW_WRITES=1` on a dedicated smoke tenant).
- `production-aws`: `/health` answers 200 and `provider-smoke.mjs` exits 0.
- An email "ALARM: academorix-security-RootUsage" from the alerts topic within a few minutes, then "OK" once
  the alarm evaluates again (about 5 minutes; no root use, so it returns to OK on its own).
- `runway check` exits 0. `runway explain` prints the Encore driver's commands for `production-aws` and ends
  with the equivalence check holding. `last-deployed-sha.mjs` prints one SHA (its stderr says
  `last-deployed` or `fallback`).

**Resetting the runway.** There is no stored state to reset. `packages/academorix/cli/src/core/scripts/ci/last-deployed-sha.script.mjs` reads GitHub's
run history each time: the base is the newest completed push run of the workflow on the branch whose
`deploy …` jobs all succeeded, and only if that SHA is an ancestor of the head; otherwise it uses `--fallback`.
So the first fully green push deploy of `backend.yml` on `main` after this proof is the new base. Nothing to
delete, no file to edit.

**If it fails**

- The backend run skips its deploy with a notice about `ENCORE_CLIENT_ID`: the `staging` GitHub Environment lost
  its secrets; re-run its Infisical sync.
- Playwright says a `SMOKE_*` variable is missing: one export line didn't run. It fails at sign-in: staging was
  not seeded, or `DemoAccountPassword` in Infisical `staging` differs from the one in Encore `staging` (run
  `sync-to-encore.sh staging env=staging DemoAccountPassword` and seed again).
- `provider-smoke.mjs` fails for a provider: its secret is unset in `production-aws`; step 12's sync.
- No alarm email: the SNS subscription was never confirmed (step 4).
- The crash event doesn't arrive: the console still has the old DSN (redeploy the frontends after
  `glitchtip-errors.md` step 5), or the ingest Bypass application is missing (step 10).
- Budget alert: AWS Budgets has no test button, and the amounts can't be lowered without a code change
  (Gaps, G6, G17). It is proven by the first real 50% email; check the budgets exist (step 6).
- `pnpm academorix runway` not found: runway has not landed on `main` yet (Gaps, G15).

## Step 15. Pause the ops tools until needed, and resume

Only the ops tools pause: Chatwoot, Twenty, GlitchTip (with `cloudflared`) and their database. Core production
(`production-aws`), the security baseline, upload scan, status page and CI cache keep running. What the code allows:

| Part | Pauses? | How |
| --- | --- | --- |
| Ops apps | yes, to zero tasks | `ci-context.sh` sets `ops.production.run=false` when `/academorix/infra/production/access-ready` is not `true`; the next deploy sets every desired count to 0 |
| Ops database (RDS) | yes, stopped | `aws rds stop-db-instance`; **AWS starts a stopped database again after 7 days**, so repeat the stop each week (Gaps, G21) |
| Ops cache (Valkey) | no | ElastiCache can't be stopped (Gaps, G18) |
| Ops NAT gateway | no | `ops.<stage>.natGateways` must be 1 or 2 (`config.ts`) (Gaps, G18) |

Monthly cost while paused: the "Paused" column of the ops table, **70.92**, so the summary's line (ii).

### 15.1 Pause

Time: 30 minutes plus your `/approve` · Profile: `ks-admin` · Region: me-central-1

**A. Start**

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ssm put-parameter --region me-central-1 \
  --name /academorix/infra/production/access-ready --type String --value false --overwrite
gh workflow run infra-platform.yml --repo academorix/academorix-legacy --ref main -f action=deploy
```

When the issue "Approve production: infra-platform `<sha>` …" opens, read it and comment exactly `/approve`.

**B. After the run is green: check the apps are at zero**

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ecs describe-services --region me-central-1 \
  --cluster academorix-ops-production \
  --services chatwoot-web chatwoot-worker twenty-server twenty-worker glitchtip-web cloudflared \
  --query 'services[].[serviceName,desiredCount,runningCount]' --output text
```

**C. Only when B shows `0 0` for all six services: stop the database, then verify**

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds stop-db-instance --region me-central-1 \
  --db-instance-identifier academorix-ops-production --db-snapshot-identifier academorix-ops-production-pause-$(date +%Y%m%d)
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds describe-db-instances --region me-central-1 \
  --db-instance-identifier academorix-ops-production --query 'DBInstances[0].DBInstanceStatus' --output text
```

**What you should see**

- The approved deploy changes only `AcademorixOpsApps-production` (desired counts to 0); block B shows `0 0`
  for all six services. Stop the database only after that.
- Block C: `stop-db-instance` answers with the status `stopping`; run the `describe-db-instances` line again
  every minute or two until it prints `stopped`, and **RDS** → **Snapshots** lists the pause snapshot.
- Each week, before day 7, run the `stop-db-instance` line again without `--db-snapshot-identifier` (AWS restarts
  a stopped database after 7 days; nothing in this account alerts you when it does).
- The status page's Support check fails and emails once. The CRM and Errors checks stay green: they only reach
  Cloudflare Access (step 7). Expected while paused.
- `production-aws`, staging and every other stack are untouched.

**If it fails**

- The ops services stay at `1 1`: the parameter still says `true`, or the run was not approved.
- `InvalidDBInstanceState`: the database is already stopped or still starting; wait and run the line again.
- A later `infra-platform` deploy that changes `AcademorixOpsData-production` while the database is stopped
  fails with `InvalidDBInstanceState`. Start the database first (15.2's `start-db-instance` and `wait` lines),
  then deploy, then stop it again (block C without the snapshot flag).
- A nightly `infra-platform` run queues a deploy: it found a change on `main`; it still waits for your
  `/approve`. Approving it keeps the tools at zero tasks while the parameter says `false`.

### 15.2 Resume

Time: 30 minutes plus your `/approve` · Profile: `ks-admin` · Region: me-central-1

**A. Start**

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds start-db-instance --region me-central-1 \
  --db-instance-identifier academorix-ops-production
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws rds wait db-instance-available --region me-central-1 \
  --db-instance-identifier academorix-ops-production
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ssm put-parameter --region me-central-1 \
  --name /academorix/infra/production/access-ready --type String --value true --overwrite
gh workflow run infra-platform.yml --repo academorix/academorix-legacy --ref main -f action=deploy
```

When the issue "Approve production: infra-platform `<sha>` …" opens, read it and comment exactly `/approve`.

**B. After the run is green**

```bash
AWS_PROFILE=ks-admin AWS_STS_REGIONAL_ENDPOINTS=legacy aws ecs describe-services --region me-central-1 \
  --cluster academorix-ops-production \
  --services chatwoot-web chatwoot-worker twenty-server twenty-worker glitchtip-web cloudflared \
  --query 'services[].[serviceName,desiredCount,runningCount]' --output text
curl -sS -o /dev/null -w '%{http_code} support\n' https://support.academorix.com/
```

**What you should see:** the wait line returns when the database is `available`; after the approved deploy,
`1 1` for the six services and `302 support` (the Access login). Sign in to each tool once (step 14, item 3).

**If it fails**

- A service rolls back after the resume: the database was not yet `available` when the tasks started. Run the
  `infra-platform` workflow again with **restart** ticked and approve.
- `302` never turns into the app after your Access login: the tunnel token was rotated meanwhile; step 10's sync.

## Later: move staging to AWS

Not now. When staging should move into the UAE account too:

1. The Encore environment `staging-aws` exists again after step 11b (the rehearsal). Keep it right-sized like
   `production-aws` (cost: about US$262 a month, table (b)).
2. Follow the cutover in `apps/academorix/docs/src/internal/runbooks/review-loop.md` §4.7 (DNS on `academorix.online`, the custom domain,
   provider redirects), sync its secrets (`sync-to-encore.sh staging env=staging-aws`), make the staging scan
   user's key (step 5 with `academorix-files-scanner-staging-aws`), then set `STAGING_ENCORE_ENV=staging-aws`.
   That variable also moves the staging frontends.
3. Still made-up data only on staging.

## Gaps

Found while writing this checklist against the code on `launch/merged-2026-11-16`. Only G22 is fixed here.

- **G1. The infrastructure code is not on `main`.** `origin/main` has no `infra/` folder and no
  `.github/workflows/infra-platform.yml`; they are on `launch/merged-2026-11-16`. The deploy roles trust only
  `infra-platform.yml` on `refs/heads/main`, and `infra-platform.md` §2 says to bootstrap from `main` after the
  merge. Nothing in steps 2 to 10 works until it lands.
- **G2. Resolved.** The repository's OIDC subject is already customised with the immutable ids the roles
  trust (step 3 checks it).
- **G3. Production's target is a repository variable.** There is no GitHub Environment named `production-aws`;
  `backend.yml` uses the GitHub Environment `production` and `PROD_ENCORE_ENV`. GitHub's required reviewers
  are not available on this plan, so the gate is the `approve-production` issue, not an Environment reviewer.
- **G4. No way to rehearse `production-aws` without making it production.** `PROD_ENCORE_ENV=production-aws` makes it the
  target of every production deploy; `packages/academorix/cli/src/core/scripts/deploy/deploy-backend.sh` accepts only `staging` or `prod` (Encore
  Cloud).
- **G5. The repository does not document what Encore creates in AWS or how big it is.** Cost (b) rests on
  Encore's public documentation and assumptions. Encore's documented cache default, `cache.m6g.large`, has no
  ElastiCache price in me-central-1. Whether `production-aws` was created on Fargate or EKS, RDS or Aurora, and with
  which sizes, is visible only in the Encore dashboard.
- **G6. Budgets can't be changed without a code change.** `config.ts` reads `budget.<name>` from CDK context,
  but `scripts/ci-context.sh` never passes it, so the defaults (account US$1,500) always apply.
- **G7. The GlitchTip admin command may not reach the database.** `infra-platform.md` §9 runs
  `./manage.py createsuperuser` through ECS Exec, but the task builds `DATABASE_URL` and `VALKEY_URL` in its
  start command only (`ops-apps-stack.ts`); an exec session does not have them.
- **G8. Upload-bucket discovery blocks every run while `production-aws` has no buckets.** `ci-context.sh` runs
  discovery for both stages in every job (staging deploy, production deploy, PR diff, nightly drift), so the
  production failure stops all of them. `infra-platform.md` §6 describes it as a production-only failure and §1
  doesn't ask for the `none` pin before the first deploy; step 4 here sets it. Discovery also skips names
  starting with `academorix-` and needs the environment in the name or tags.
- **G9. The status page doesn't watch `production-aws`.** `infra/platform/config/gatus.yaml` checks the Encore Cloud
  hosts (`api.academorix.com`, `staging.api.academorix.com`, the apps), not `production-aws`'s own URL.
- **G10. `apps/academorix/docs/src/internal/runbooks/ci.md` is out of date for infra.** "What is gated" says `infra-platform.yml` is on
  branch `feat/infra-platform` and gated "once adopted"; the workflow already calls `approve-production`.
- **G11. Staging ops hosts don't match the Chatwoot pin.** With `OPS_APPS_STAGING=true` the staging Chatwoot is
  `support-staging.academorix.com` (`config.ts`), but `ops-integrations-uae.md` says the console, app and server
  accept only `https://support.academorix.com` or a `support` host under `academorix.online`.
- **G12. No production data move.** Nothing in the code or runbooks copies data from Encore Cloud `prod` to
  `production-aws`, or moves `api.academorix.com`. Step 12 only deploys the code.
- **G13. Secrets Manager count in `production-aws` is unknown.** 86 declared secrets would be 86 entries (US$34 a
  month) if Encore keeps one entry per secret; Encore's docs don't say.
- **G14. Two stacks are outside me-central-1 by design.** The status page is in eu-west-1 and the budgets in
  us-east-1. Neither holds personal data (tested in `infra/platform/src/__tests__`).
- **G15. Runway is not on `main` or the launch branch.** `packages/academorix/cli/src/core/scripts/runway`, `packages/academorix/cli/src/core/scripts/ci/last-deployed-sha.script.mjs`,
  `.github/workflows/deploy-plan.yml` and the `runway.yaml` files exist only on
  `backup/feat--deploy-units-2026-11-16`. Runway is report-only (shadow): it plans and explains, it deploys
  nothing, and no workflow uses `last-deployed-sha.mjs` yet.
- **G16. The smoke suite runs only from a laptop, against Encore Cloud staging.** `e2e.yml` leaves out the
  `smoke*` projects, and `e2e.yml` / `api-e2e.yml` test a local `encore run` only. There is no stored home for
  the `SMOKE_*` values (step 14 maps the demo accounts onto them by hand). Production gets only `/health` and
  `provider-smoke.mjs`; `smoke:prod` needs production accounts and hosts that point at `production-aws`.
- **G17. A budget alert can't be tested.** No test notification in AWS Budgets, and the amounts are fixed in
  code (G6).
- **G18. The ops NAT gateway and Valkey cache can't be paused.** `config.ts` accepts `natGateways` of 1 or 2
  only, and ElastiCache can't be stopped. Deleting `AcademorixOpsData-production` is not a pause: production
  keeps its database, buckets and secrets on delete (`RETAIN`), and their fixed names would clash when the
  stack is created again. Paused, they cost about US$54 a month (summary line (ii) includes it).
- **G19. No off switch for the status page and CI cache.** `status.run` and `ciCache.run` follow only whether
  their secrets are filled. They stay on in this plan.
- **G20. Withdrawn.** The Encore environments are never paused or deleted (owner, 17 Nov 2026).
- **G21. Nothing re-stops the stopped ops database.** AWS starts a stopped RDS instance after 7 days; the
  repository has no schedule for it, so the owner repeats the stop each week.
- **G22. The CI roles could not read the Docker Hub credential's metadata.** `scripts/ci-context.sh` runs
  `secrets-ready.sh` on `ecr-pullthroughcache/docker-hub` in me-central-1, but the roles' `SecretMetadataOnly`
  statement (`src/ci-stack.ts`) covered only `academorix/*`, so every job that builds the context (deploys, PR
  diff, drift) stopped with AccessDenied. Fixed on this branch in separate commits: a statement
  `DockerHubCredentialMetadata` with `DescribeSecret` and `ListSecretVersionIds` on that one secret in
  me-central-1: two resources, `…:secret:ecr-pullthroughcache/docker-hub` (a secret that doesn't exist yet can be
  authorised only by the name without a suffix, which the first step-4 run needs, because `AcademorixRegistry`
  creates the secret in that same run) and `…:secret:ecr-pullthroughcache/docker-hub-??????` (Secrets Manager's
  six-character suffix), with a stack test that also forbids any read of the value. It must land on `main` and be
  deployed by step 2 before step 4.
- **G23. No script copies the CI cache tokens to Infisical.** `sync-secrets.sh` goes Infisical → AWS only; the
  generated turbo tokens go AWS → Infisical by hand through the clipboard (step 9).
- **G24. No app talks to `production-aws` yet.** The production console and apps call `api.academorix.com` (Encore
  Cloud `prod`) until it moves (G12), so an end-to-end EICAR upload on `production-aws` waits for that; step 14 checks
  the GuardDuty plans' status instead.
- **G25. Cloudflare's Free plan limits the sign-in rate limit.** One rule with a 10-second period; the 1-minute,
  10-minute-block rules of `infra-platform.md` §5 need a paid plan.
- **G26. A new AWS account must be verified by AWS Support before CloudFront works.** Encore creates a CloudFront
  distribution for the public `brand-assets` bucket (`services/platform/files/src/modules/files/services/bucket.service.ts`), and a deploy into
  393764321955 failed on 17 Nov 2026 with "AccessDenied: Your account must be verified before you can add new
  CloudFront resources … contact AWS Support" (`CreateDistributionWithTags`, 403). Nothing in the code can fix
  it: the owner opens an **Account and billing** case (**Account** → **Other Account Issues**, free on Basic
  support) with the error text (step 1), then runs the deploy again (step 12).
- **G27. The status page can't see the CRM and Errors apps.** Their checks in `gatus.yaml` (`/healthz`,
  `/_health/`) run without a login and reach Cloudflare Access (step 10), so they stay green whatever the apps do.
  Seeing the apps would need an Access Bypass for exactly those two paths (not added here: it would expose them)
  or a different check.
- **G28 (closed by #968). A deploy of `staging-aws` on its own, through CI.** The backend workflow's manual run
  offered only `staging`, `dev` and `prod`, and setting `STAGING_ENCORE_ENV=staging-aws` would also move the
  staging frontends. #968 adds `env=staging-aws` to the workflow as a target on its own (the rollout API takes any
  environment name). There is no hand path: the owner's rule (18 Nov) is that every deploy runs through the
  runway and CI. Step 11b B uses it, so #968 has to land on the launch base before step 11b. This also answers
  G4 for the infrastructure: the rehearsal on `staging-aws` proves the AWS build before `production-aws`.
