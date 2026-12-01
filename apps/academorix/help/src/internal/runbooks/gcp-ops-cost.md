# Ops tools on Google Cloud: bill of materials and cost (ACA-2121, ACA-2119)

Status: **costed plan, nothing applied.** This is the bill of materials for `infra/gcp-ops` (GlitchTip
first, then Chatwoot ACA-2119 and Twenty ACA-2122) as laid out on the shared ops platform
(`feat/infra-gcp-ops-apps-2026-11-27`, d569a2f4f7): one network, one Cloud SQL instance, one
Memorystore Redis, and per app a database, a private bucket, its secret names and, after the owner's
yes for that app, its Cloud Run service. The tfvars of each environment point here
(`infra/gcp-ops/envs/<env>.tfvars`); the runbooks are `apps/academorix/help/src/internal/runbooks/gcp-glitchtip.md` and
`apps/academorix/help/src/internal/runbooks/gcp-chatwoot.md`. Chatwoot's own lines (web, Sidekiq worker, retention job; ACA-2119 at
0ec89d7be1 on the same branch) are section 6: they are what the owner's cost yes for Chatwoot covers.

The owner already said "cost is okay, deploy" (26 Nov, CTO decision on ACA-2121). This page is what
that yes covers, so the apply request can be checked against it. A month is 730 hours (2,628,000 s).
Prices are USD list prices before tax, with no committed-use discount.

## 1. Where the unit prices come from (read 27 Nov 2026)

| Item | Unit price | Source | Firm or estimate |
| --- | --- | --- | --- |
| Cloud Run, instance-based billing, europe-west1 (Tier 1) | $0.000018 per vCPU-second, $0.000002 per GiB-second | cloud.google.com/run/pricing, default table | firm |
| Cloud Run, instance-based billing, me-central1 (Tier 2) | $0.0000216 per vCPU-second, $0.0000024 per GiB-second | the page lists me-central1 under Tier 2; the rates are the ones behind the owner-approved scanner line in `apps/academorix/help/src/internal/runbooks/gcp-infra.md` section 11 (1 vCPU / 3 GiB always on = 2,628,000 s × (0.0000216 + 3 × 0.0000024) = $75.69), which is 1.2 × Tier 1 | firm (matches an approved figure to the cent) |
| Cloud SQL Enterprise, us-central1 | $0.0413 per vCPU-hour, $0.007 per GiB-hour; HA twice that | cloud.google.com/sql/pricing, default table | firm |
| Cloud SQL Enterprise, europe-west1 | same as us-central1 | Bytebase dbcost (updated 16 Nov 2026): `db-standard-2` $99 a month in both regions, which is 730 × (2 × 0.0413 + 7.5 × 0.007) = $98.62 | firm |
| Cloud SQL Enterprise, me-central1 | `db-standard-2` (2 vCPU / 7.5 GB, the shape of `db-custom-2-7680`) $120 a month zonal; HA $240 | Bytebase dbcost, same read; HA bills vCPU and memory twice | close (±$2) |
| Cloud SQL SSD storage, us-central1 and europe-west1 | $0.17 per GiB-month zonal, $0.34 HA; backups $0.08 per GiB-month | cloud.google.com/sql/pricing | firm |
| Cloud SQL SSD storage and backups, me-central1 | 1.2 × the us-central1 rate | the same 1.2 regional factor as Cloud Run and Cloud SQL compute | estimate |
| Memorystore for Redis, us-central1 | Basic M1 (1–4 GiB) $0.049, Standard M1 $0.064 per GiB-hour | cloud.google.com/memorystore/docs/redis/pricing, default table | firm |
| Memorystore for Redis, europe-west1 | taken as us-central1 | not read for the region | estimate |
| Memorystore for Redis, me-central1 | 1.2 × us-central1: Standard M1 $0.0768 per GiB-hour | the same 1.2 factor | estimate |
| Cloud Run, request-based billing (`cpu_idle = true`), Tier 1 | active: $0.000024 per vCPU-second, $0.0000025 per GiB-second, $0.40 per million requests; an idle minimum instance: $0.0000025 per vCPU-second and per GiB-second | cloud.google.com/run/pricing, as last read; the page did not render without a browser on 27 Nov | estimate |
| Cloud Run worker pools and jobs, Tier 1 | taken at the instance-based rate ($0.000018 per vCPU-second, $0.000002 per GiB-second) | jobs are billed instance-based; worker pools are priced per running instance, taken at the same rate | estimate (worker pools) |
| Cloud Run in me-central1, request-based, worker pools, jobs | 1.2 × Tier 1, as for instance-based billing above | the same 1.2 factor | estimate |
| Cloud Scheduler | $0.10 per job a month, the first 3 jobs of the billing account free | cloud.google.com/scheduler/pricing | firm |
| Secret Manager | $0.06 per active secret version per location a month; $0.03 per 10,000 accesses | cloud.google.com/secret-manager/pricing | firm |
| Cloud Storage Standard, regional | europe-west1 $0.020, me-central1 about $0.030 per GiB-month (the rate behind row 7 of section 2) | cloud.google.com/storage/pricing | firm (europe-west1), estimate (me-central1) |

Region tables on Google's pricing pages load in the browser, so the me-central1 rows marked
"estimate" could not be read without credentials. Section 5 says how the apply request replaces them.

## 2. Production (`academorix-ops`, Doha me-central1)

Shape from `infra/gcp-ops/envs/production.tfvars`: `db_tier = "db-custom-2-7680"`,
`db_high_availability = true`, `redis_tier = "STANDARD_HA"`, `redis_memory_gb = 1`.

| # | Resource | Size | Monthly (USD) |
| --- | --- | --- | --- |
| 1 | Cloud Run `academorix-glitchtip`, app container | 1 vCPU / 1 GiB, one instance always on, CPU always allocated | 63.07 |
| 2 | Same service, Cloud SQL Auth Proxy sidecar | 1 vCPU / 256 MiB (module default), always on with the app | 58.34 |
| 3 | Cloud SQL `academorix-ops`, PostgreSQL 16 Enterprise | `db-custom-2-7680`, regional (HA), shared by three databases | 240.00 |
| 4 | Its SSD storage | 10 GiB (provider default, autoresize on), HA | 4.08 |
| 5 | Its backups and point-in-time recovery logs | 14 backups + 7 days of logs, about 10 GiB used | 0.96 |
| 6 | Memorystore `academorix-ops` (Chatwoot and Twenty only) | Standard HA, 1 GiB, RDB snapshot hourly | 56.06 |
| 7 | Bucket `<project>-glitchtip-attachments` | regional Standard, about 5 GiB (90-day life) | 0.15 |
| 8 | Secret Manager `glitchtip-secret-key`, `ops-resend-smtp-key` | 2 secrets × 1 version, one location | 0.12 |
| 9 | Artifact Registry mirror (`images.json`: GlitchTip, Chatwoot, Twenty, Auth Proxy) | about 2.3 GB, first 0.5 GB free | 0.18 |
| 10 | VPC, subnet, private services range and peering, Direct VPC egress | no NAT, no load balancer, no public IP | 0.00 |
| 11 | Internet egress (staff pages, SDK replies) and Cloud Logging | well inside the free 50 GiB of logs | under 1.00 |
| | **Total, GlitchTip serving on the shared platform** | | **about 424** |

Rows 1–2 are the only per-app line for GlitchTip. Rows 3–11 are the platform; Chatwoot and Twenty add
their own Cloud Run lines (their service modules, ACA-2119 / ACA-2122) and almost nothing else.
Chatwoot's lines are section 6.

## 3. Staging (`academorix-staging`, Belgium europe-west1)

Shape from `infra/gcp-ops/envs/staging.tfvars`: `db_tier = "db-custom-1-3840"`,
`db_high_availability = false`, `redis_tier = "BASIC"`, `redis_memory_gb = 1`.

| # | Resource | Size | Monthly (USD) |
| --- | --- | --- | --- |
| 1 | Cloud Run `academorix-glitchtip`, app container | 1 vCPU / 1 GiB, always on (the module pins one instance) | 52.56 |
| 2 | Auth Proxy sidecar | 1 vCPU / 256 MiB | 48.62 |
| 3 | Cloud SQL `academorix-ops` | `db-custom-1-3840`, zonal | 49.31 |
| 4 | SSD storage | 10 GiB, zonal | 1.70 |
| 5 | Backups and logs | about 5 GiB | 0.40 |
| 6 | Memorystore | Basic, 1 GiB | 35.77 |
| 7–11 | Bucket, secrets, registry, network, egress, logs | as production, smaller | about 1.00 |
| | **Total** | | **about 189** |

Both environments together: **about $613 a month** once GlitchTip serves. The Cloud Run free tier
(240,000 vCPU-seconds and 450,000 GiB-seconds a month per billing account, about $5) is shared with
the scanner and left out.

## 4. Two things the owner's yes should know

1. **Redis is created on the first apply although GlitchTip does not use it.** `infra/gcp-ops/redis.tf`
   has no `count`, so the GlitchTip-only apply pays row 6 ($56.06 production, $35.77 staging) until
   Chatwoot or Twenty serves. Gating it on `serve.chatwoot || serve.twenty` (a `count` and a `one()`
   in the two Redis URLs in `main.tf`) brings the GlitchTip-only months to about **$368** in
   production and **$153** in staging. This is a change on the shared-platform branch, not decided
   here.
2. **The sidecar costs almost as much as the app.** Cloud Run bills CPU per container, and the proxy
   asks for 1 vCPU (read 8 in `apps/academorix/help/src/internal/runbooks/gcp-glitchtip.md`). If staging accepts
   `cloud_sql_proxy.cpu = "0.25"` beside an always-allocated app, production saves $42.57 and staging
   $35.48 a month. Staging confirms it first; the design does not change.

For scale: the plan on `development` (a dedicated `db-custom-1-3840` for GlitchTip, password in state,
no sidecar) would be about $63 (Cloud Run) + $120 (HA `db-custom-1-3840` at the me-central1 rate) ≈
$190 in production, but it serves one app; the shared platform serves three on one instance (CTO
ruling 2, 27 Nov). A one-year committed-use discount on Cloud SQL (25 % off vCPU and memory) would take
about $60 off row 3; that is a later choice once the size is proven.

## 5. Before the apply request

The apply request (CI, `infra-gcp.yml` pattern, production after `approve-production`) carries the
figures read from the Cloud Billing Catalog API with the read-only plan identity, as for the scanner.
It replaces every "estimate" row in section 1 with the SKU price for the region:

- Cloud Run: CPU and memory allocation time, instance-based, me-central1 and europe-west1;
- Cloud SQL for PostgreSQL: regional (HA) vCPU and RAM in Doha, zonal vCPU and RAM in Belgium, SSD
  storage and backups in both;
- Memorystore for Redis: Standard M1 capacity in Doha, Basic M1 capacity in Belgium;
- for Chatwoot (section 6): Cloud Run request-based CPU and memory, active and idle minimum instance, and
  Cloud Run worker pool CPU and memory, in both regions.

If any total moves by more than 10 % from this page, the request says so and waits for the owner's word
again. The DNS record for `errors.academorix.com` and the DSN values in Infisical stay owner steps
(`apps/academorix/help/src/internal/runbooks/gcp-glitchtip.md` section 5).

## 6. Chatwoot (ACA-2119): what the owner's cost yes covers

Sized from `infra/gcp-ops/chatwoot/main.tf` at 0ec89d7be1 (`feat/infra-gcp-ops-apps-2026-11-27`). Nothing
here exists until `serve = { chatwoot = true }`, which waits on the owner's yes to this section, his DNS
record for `support.academorix.com` and the HMAC token in Infisical (CTO decision, 26 Nov). Staging is
applied through CI first; the chat stays off (`support.chat.provider = none`) in both environments.
Chatwoot adds no database instance and no Redis: it takes its own database and IAM user on the shared
instance (row 3) and Redis index 1 on the shared Memorystore (row 6), which until now was paid for
nothing on a GlitchTip-only apply (section 4, item 1).

**How the web service bills.** The web service keeps one instance warm (`min_instances = 1`, at most 2)
with `cpu_idle = true`, so Cloud Run bills it request-based: full rate while a request is open, the idle
rate otherwise. An agent's open dashboard holds an Action Cable websocket, which is an open request, so
every hour an agent has Chatwoot open is an active hour. The table shows the ceiling (an agent connected
all 730 hours) and a working month (300 active hours: about ten hours a day, every day). The second
instance only starts past 80 concurrent requests, which a launch support team does not reach.

### Production (`academorix-ops`, Doha me-central1)

| # | Resource | Size | Ceiling (USD) | Working month (USD) |
| --- | --- | --- | --- | --- |
| C1 | Cloud Run `academorix-chatwoot`, app container | 1 vCPU / 2 GiB, one instance, request-based | 91.45 | 51.52 |
| C2 | Same service, Auth Proxy sidecar | 1 vCPU / 256 MiB, billed with the app | 77.65 | 37.72 |
| C3 | Worker pool `academorix-chatwoot-worker` (Sidekiq), app | 1 vCPU / 2 GiB, one instance always running | 69.38 | 69.38 |
| C4 | Worker pool, Auth Proxy sidecar | 1 vCPU / 256 MiB, always running | 58.34 | 58.34 |
| C5 | Cloud Run job `academorix-chatwoot-retention` + its sidecar | daily, about 5 minutes (30 × 300 s) | 0.44 | 0.44 |
| C6 | Cloud Scheduler `academorix-chatwoot-retention` | one job | 0.10 | 0.10 |
| C7 | Bucket `<project>-chatwoot-storage` (Cloud Storage FUSE) | regional Standard, about 10 GiB of attachments | 0.30 | 0.30 |
| C8 | Secret Manager, five Chatwoot secrets | 1 version each, one location (the Resend key is shared, row 8) | 0.30 | 0.30 |
| C9 | Its database on the shared instance | about 5 GiB more HA SSD in the first year (autoresize) | 2.04 | 2.04 |
| C10 | Egress to agents' browsers and widget, requests, logs | small; inside the free logging allowance | under 1.00 | under 1.00 |
| | **Chatwoot, production** | | **about 301** | **about 221** |

### Staging (`academorix-staging`, Belgium europe-west1)

| # | Resource | Size | Ceiling (USD) | Working month (USD) |
| --- | --- | --- | --- | --- |
| C1 | Web app container | 1 vCPU / 2 GiB, request-based | 76.21 | 42.93 |
| C2 | Web Auth Proxy sidecar | 1 vCPU / 256 MiB | 64.71 | 31.43 |
| C3 | Worker pool app | 1 vCPU / 2 GiB, always running | 57.82 | 57.82 |
| C4 | Worker pool sidecar | 1 vCPU / 256 MiB, always running | 48.62 | 48.62 |
| C5–C10 | Retention job, scheduler, bucket (fake data, about 1 GiB), secrets, database growth, egress | as production, smaller | about 2.00 | about 2.00 |
| | **Chatwoot, staging** | | **about 249** | **about 183** |

How the rows are worked (Tier 1 rates; production is 1.2 × each figure):

- C1 ceiling: 2,628,000 s × (0.000024 + 2 × 0.0000025) = $76.21. Working month: 1,080,000 active s ×
  0.000029 + 1,548,000 idle s × (0.0000025 + 2 × 0.0000025) = $31.32 + $11.61 = $42.93.
- C2 ceiling: 2,628,000 s × (0.000024 + 0.25 × 0.0000025) = $64.71. Working month: 1,080,000 ×
  0.000024625 + 1,548,000 × 0.000003125 = $26.60 + $4.84 = $31.43.
- C3: 2,628,000 s × (0.000018 + 2 × 0.000002) = $57.82. C4: 2,628,000 s × (0.000018 + 0.25 × 0.000002)
  = $48.62 (the same figure as GlitchTip's sidecar, row 2 of section 3).
- C5: 9,000 s × (0.000022 + 0.0000185) = $0.36 (1 vCPU / 2 GiB app and 1 vCPU / 256 MiB proxy).
- C6: Cloud Scheduler's three free jobs are taken as already used by other jobs on the billing account.

**With the platform.** Production with GlitchTip and Chatwoot serving: about $424 + $301 = **$725** at the
ceiling, **$645** in a working month. Staging: about $189 + $249 = **$438**, or **$372**. Section 4,
item 1 no longer applies once Chatwoot serves: the Redis row then has a user.

**Two things the owner's yes for Chatwoot should know.**

1. **The two Auth Proxy sidecars cost about as much as Chatwoot's web container.** They ask for 1 vCPU
   each (module default). At `cloud_sql_proxy.cpu = "0.25"` the worker's sidecar (C4) saves $42.57 a
   month in production and $35.48 in staging, and the web sidecar (C2) about $27 (working month) to $57
   (ceiling) in production, $22 to $47 in staging. The same staging check as section 4, item 2 decides it for all three apps.
2. **The worker never scales to zero.** Sidekiq sends mail, notifications and file purges and runs
   Chatwoot's scheduled jobs, so it runs one instance all month (CTO ruling 3: minimum instances 1).
   Rows C3 and C4 are fixed whatever the agents do; only C1 and C2 move with agent hours.

The apply request for Chatwoot carries these rows with the Billing Catalog prices for the Cloud Run
SKUs above (section 5). If its production total moves by more than 10 % from **about $301 a month at the
ceiling**, the request says so and waits for the owner's word again.
