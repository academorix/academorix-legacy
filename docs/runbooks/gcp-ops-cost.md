# Ops tools on Google Cloud: bill of materials and cost (ACA-2121)

**Superseded.** The root moved to `infra/figentra-ops` on 27 Nov (production only) and its current bill of
materials is `docs/runbooks/figentra-ops-cost.md`; this page stays for the Doha prices other pages cite. The
self-hosted support desk once costed here was withdrawn before anything was made (owner, 29 Nov 2026; ACA-2838):
support runs on Zoho Desk, and its lines are gone from this page (30 Nov).

Status: **costed plan, nothing applied.** This is the bill of materials for `infra/gcp-ops` (GlitchTip
first, then Twenty ACA-2122) as laid out on the shared ops platform
(`feat/infra-gcp-ops-apps-2026-11-27`, d569a2f4f7): one network, one Cloud SQL instance, one
Memorystore Redis, and per app a database, a private bucket, its secret names and, after the owner's
yes for that app, its Cloud Run service. The tfvars of each environment point here
(`infra/gcp-ops/envs/<env>.tfvars`); the runbook is `docs/runbooks/gcp-glitchtip.md`.

The owner already said "cost is okay, deploy" (26 Nov, CTO decision on ACA-2121). This page is what
that yes covers, so the apply request can be checked against it. A month is 730 hours (2,628,000 s).
Prices are USD list prices before tax, with no committed-use discount.

## 1. Where the unit prices come from (read 27 Nov 2026)

| Item | Unit price | Source | Firm or estimate |
| --- | --- | --- | --- |
| Cloud Run, instance-based billing, europe-west1 (Tier 1) | $0.000018 per vCPU-second, $0.000002 per GiB-second | cloud.google.com/run/pricing, default table | firm |
| Cloud Run, instance-based billing, me-central1 (Tier 2) | $0.0000216 per vCPU-second, $0.0000024 per GiB-second | the page lists me-central1 under Tier 2; the rates are the ones behind the owner-approved scanner line in `docs/runbooks/gcp-infra.md` section 11 (1 vCPU / 3 GiB always on = 2,628,000 s × (0.0000216 + 3 × 0.0000024) = $75.69), which is 1.2 × Tier 1 | firm (matches an approved figure to the cent) |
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
| 3 | Cloud SQL `academorix-ops`, PostgreSQL 16 Enterprise | `db-custom-2-7680`, regional (HA), shared by the apps' databases | 240.00 |
| 4 | Its SSD storage | 10 GiB (provider default, autoresize on), HA | 4.08 |
| 5 | Its backups and point-in-time recovery logs | 14 backups + 7 days of logs, about 10 GiB used | 0.96 |
| 6 | Memorystore `academorix-ops` (Twenty only) | Standard HA, 1 GiB, RDB snapshot hourly | 56.06 |
| 7 | Bucket `<project>-glitchtip-attachments` | regional Standard, about 5 GiB (90-day life) | 0.15 |
| 8 | Secret Manager `glitchtip-secret-key`, `ops-resend-smtp-key` | 2 secrets × 1 version, one location | 0.12 |
| 9 | Artifact Registry mirror (`images.json`: GlitchTip, Twenty, Auth Proxy) | at most about 2.3 GB, first 0.5 GB free | 0.18 |
| 10 | VPC, subnet, private services range and peering, Direct VPC egress | no NAT, no load balancer, no public IP | 0.00 |
| 11 | Internet egress (staff pages, SDK replies) and Cloud Logging | well inside the free 50 GiB of logs | under 1.00 |
| | **Total, GlitchTip serving on the shared platform** | | **about 424** |

Rows 1–2 are the only per-app line for GlitchTip. Rows 3–11 are the platform; Twenty adds its own Cloud
Run lines (its service module, ACA-2122) and almost nothing else.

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
   Twenty serves. Gating it on `serve.twenty` (a `count` and a `one()` in the Redis URL in `main.tf`) brings the GlitchTip-only months to about **$368** in
   production and **$153** in staging. This is a change on the shared-platform branch, not decided
   here.
2. **The sidecar costs almost as much as the app.** Cloud Run bills CPU per container, and the proxy
   asks for 1 vCPU (read 8 in `docs/runbooks/gcp-glitchtip.md`). If staging accepts
   `cloud_sql_proxy.cpu = "0.25"` beside an always-allocated app, production saves $42.57 and staging
   $35.48 a month. Staging confirms it first; the design does not change.

For scale: the plan on `development` (a dedicated `db-custom-1-3840` for GlitchTip, password in state,
no sidecar) would be about $63 (Cloud Run) + $120 (HA `db-custom-1-3840` at the me-central1 rate) ≈
$190 in production, but it serves one app; the shared platform serves every ops app on one instance (CTO
ruling 2, 27 Nov). A one-year committed-use discount on Cloud SQL (25 % off vCPU and memory) would take
about $60 off row 3; that is a later choice once the size is proven.

## 5. Before the apply request

The apply request (CI, `infra-gcp.yml` pattern, production after `approve-production`) carries the
figures read from the Cloud Billing Catalog API with the read-only plan identity, as for the scanner.
It replaces every "estimate" row in section 1 with the SKU price for the region:

- Cloud Run: CPU and memory allocation time, instance-based, me-central1 and europe-west1;
- Cloud SQL for PostgreSQL: regional (HA) vCPU and RAM in Doha, zonal vCPU and RAM in Belgium, SSD
  storage and backups in both;
- Memorystore for Redis: Standard M1 capacity in Doha, Basic M1 capacity in Belgium.

If any total moves by more than 10 % from this page, the request says so and waits for the owner's word
again. The DNS record for `errors.academorix.com` and the DSN values in Infisical stay owner steps
(`docs/runbooks/gcp-glitchtip.md` section 5).

## 6. (withdrawn) The self-hosted support desk

This section priced a self-hosted support desk on the shared platform. It was withdrawn before anything was
made (owner, 29 Nov 2026; ACA-2838): support runs on Zoho Desk, so it adds nothing here. The number stays so
the references to the sections above hold.
