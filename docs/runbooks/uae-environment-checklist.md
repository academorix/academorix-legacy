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
>    personal data is created in me-central-1. Two stacks sit elsewhere on purpose and hold no personal
>    data: the status page in eu-west-1 (check results only, so it survives a UAE outage) and the budgets
>    in us-east-1 (AWS Budgets lives there). AI processing in the EU or the US is an allowed exception;
>    storage stays in the UAE.
> 3. **No secret values anywhere.** Values live in Infisical first. The repository's sync scripts copy them
>    to AWS or Encore through stdin, never printed. This page names secrets; it never shows a value. Never
>    type a value into `aws secretsmanager put-secret-value` or `encore secret set` by hand.
> 4. **Production is reached only through the GitHub production approval.** Every production deploy runs in
>    the GitHub Environment `production` and waits for your `/approve` on the "Approve production" issue
>    (`approve-production.yml`; GitHub's own required reviewers need Enterprise on this private repository).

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
| S3 attachment buckets and access logs | 0.025 per GB-month | 5 GB (A) | 0.12 |
| **Subtotal** | | | **270.39** |

With the ops services at zero tasks (before steps 9 and 10, or with `run=false`) the same two stacks cost
**129.79** a month: everything above except the two Fargate rows.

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
| CloudWatch Logs ingest | 0.57 per GB | 0.5 GB (A) | 0.28 |
| **Subtotal** | | | **13.38** |

**Budgets, Bedrock user, CI roles** (`AcademorixBudgets` in us-east-1, `AcademorixBedrockAccess`,
`AcademorixInfraCi`): 8 budgets without actions are free (AWS Budgets charges only action-enabled budgets
after 62 budget-days); IAM is free. **0.00**.

| (a) Total | Month (US$) |
| --- | --- |
| Ops apps, production | 270.39 |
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
- **The app's own declarations in `services/`** (counted on this branch): 42 `SQLDatabase` declarations (one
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
| Fargate x86 vCPU: one task of 1 vCPU (A: all services in one process, one task) | 0.0526 per vCPU-hour | 730 h | 38.40 |
| Fargate x86 memory: 2 GB | 0.0058 per GB-hour | 1,460 GB-h | 8.47 |
| Application Load Balancer | 0.028224 per hour | 730 h | 20.60 |
| ALB capacity units | 0.00896 per LCU-hour | 0.5 LCU average (A) | 3.27 |
| Public IPv4: ALB in 2 AZs + NAT | 0.005 per hour | 3 × 730 h | 10.95 |
| NAT gateway, 1 (A: the docs say "a NAT Gateway") | 0.0528 per hour | 730 h | 38.54 |
| NAT data processed | 0.0528 per GB | 20 GB (A) | 1.06 |
| SQS receive calls: 264 subscriptions long-polling (20 s), about 3 calls a minute each (A) | 0.44 per million | 34.7 million | 15.26 |
| Secrets Manager: one entry per declared secret (A) | 0.40 per secret | 86 | 34.40 |
| CloudWatch Logs ingest | 0.63 per GB | 5 GB (A) | 3.15 |
| ECR storage (app images) | 0.10 per GB-month | 2 GB (A) | 0.20 |
| **Per environment, Encore defaults** | | | **1,052.21** |

Per environment, **right-sized** on the environment's Infrastructure page in the Encore dashboard (Encore's
docs say the instance class and Multi-AZ can be changed there): `db.t4g.medium` Single-AZ, one
`cache.t3.micro` Redis node per cache cluster, everything else as above.

| Resource | Unit price (US$) | Hours / quantity | Month (US$) |
| --- | --- | --- | --- |
| RDS PostgreSQL `db.t4g.medium`, Single-AZ | 0.076 per hour | 730 h | 55.48 |
| RDS gp2 storage, 10 GB | 0.1397 per GB-month | 10 GB | 1.40 |
| ElastiCache `cache.t3.micro` Redis, 2 nodes (one per cache cluster) | 0.0198 per node-hour | 1,460 node-h | 28.91 |
| Fargate, load balancer, public IPv4, NAT, SQS, secrets, logs, ECR (the same rows as above) | | | 174.30 |
| **Per environment, right-sized** | | | **260.09** |

| (b) Total, both environments | Month (US$) |
| --- | --- |
| `staging-aws` + `prod-aws` at Encore's defaults | **about 2,104** |
| `staging-aws` + `prod-aws` right-sized as above | **about 520** |

Biggest items at the defaults: the four ElastiCache nodes per environment (558), the Multi-AZ `db.m5.large`
(317) and the NAT gateways (about 39 each plus addresses). Right-sizing the database and caches is the
single largest saving: decide it before or right after the first deploy (step 12).

### The earlier estimate, checked

- **"About US$334 a month with the tools running": confirmed, about US$328.** The difference is in the
  assumed usage rows (A), not the fixed prices. ADR 0044's table (about US$350) and this page agree within
  the pilot assumptions.
- **"About US$127 at the first deploy": not right for Encore.** US$127 is the runbook's figure for the
  production ops stacks with **zero tasks** (`infra-platform.md` §3, "about US$127 a month idle"; read
  today: 129.79). It is not what Encore starts. The first Encore deploys of `staging-aws` and `prod-aws`
  add about **US$520 a month** if you right-size the database and caches, and about **US$2,100** at
  Encore's defaults, because each environment gets its own Multi-AZ database server, replicated caches,
  load balancer and NAT gateway.

