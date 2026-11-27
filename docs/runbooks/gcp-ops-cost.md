# Ops tools on Google Cloud: bill of materials and cost (ACA-2121, ACA-2119, ACA-2122)

Status: **costed plan, nothing applied.** This is the bill of materials for the ops root `infra/gcp-ops`
(CTO rulings 1–2 and 7, 27 Nov; the later access, Redis and database rulings of 27 Nov change no figure, see
the note before section 3), sized from the code on `feat/infra-gcp-ops-apps-2026-11-27`:
GlitchTip (d569a2f4f7), Chatwoot (0ec89d7be1), Twenty (c80354b073), bootstrap and CI (936c82b276). It
covers the shared platform (network, one Cloud SQL instance, one Memorystore Redis, the Resend key) and,
per app, the database, bucket, secret names and the Cloud Run services an app gets with `serve.<app> = true`.

**Cost levers 1–3 are DECIDED (CTO, 27 Nov) and in the code** (section 8): the Auth Proxy sidecar at a quarter
vCPU on staging (production stays at 1 vCPU until staging proves it, a later change), Memorystore only while
Chatwoot or Twenty serves, and staging apps serving only while they are checked. Sections 3–7 are re-totalled
with them; the totals before the levers stay in section 7 for comparison.

**Staging moved to Doha (27 Nov).** The CTO's project-boundary ruling (27 Nov, FIG-88) puts staging in the ops
tools' own project `academorix-ops-staging` in `me-central1`, like production. The staging columns below with
the levers are still worked at the Belgium rates of section 1 and are not yet re-priced for Doha; production
figures are unchanged by the move.

**The owner says yes per app before its production apply** (ruling 7). Each yes covers the app's section
below; the first yes also covers the platform (section 3). `serve` is empty in both tfvars today, so a
first apply creates only the platform and the per-app data layer (section 3 and the "always" rows).

All figures are USD list prices before tax, with no committed-use discount and no free tier. A month is 730
hours (2,628,000 s). Totals are rounded to the dollar; rows to the cent.

## 1. Unit prices (official GCP pricing pages, read 27 Nov 2026)

Each pricing page has a region selector. The tables below were read for **Doha (`me-central1`)**, both
environments since 27 Nov, and **Belgium (`europe-west1`)**, staging's region until then (kept for the record;
no longer used), from the region tables embedded in the page (the same data the selector shows).

| # | Item | Doha `me-central1` (production and staging) | Belgium `europe-west1` (record only) | Source |
| --- | --- | --- | --- | --- |
| U1 | Cloud Run, services with instance-based billing (CPU always allocated) | $0.0000216 per vCPU-s, $0.0000024 per GiB-s | $0.000018, $0.000002 | [Cloud Run pricing][run], "Services (Instance-based billing)"; Doha is listed under Tier 2, Belgium under Tier 1 |
| U2 | Cloud Run, services with request-based billing (`cpu_idle = true`), active | $0.0000336 per vCPU-s, $0.0000035 per GiB-s | $0.000024, $0.0000025 | [Cloud Run pricing][run], "Services (requests-based billing)" |
| U3 | Same, idle time of a minimum instance | $0.0000035 per vCPU-s and per GiB-s | $0.0000025, $0.0000025 | same table |
| U4 | Same, requests | $0.40 per million | $0.40 per million | same table |
| U5 | Cloud Run jobs | $0.0000216 per vCPU-s, $0.0000024 per GiB-s | $0.000018, $0.000002 | [Cloud Run pricing][run], "Jobs" |
| U6 | Cloud Run worker pools | $0.000013493 per vCPU-s, $0.000001482 per GiB-s | $0.000011244, $0.000001235 | [Cloud Run pricing][run], "Worker pools" |
| U7 | Cloud SQL Enterprise, general-purpose machines (`db-custom-*`), zonal | $0.0502 per vCPU-hour, $0.0085 per GiB-hour | $0.0413, $0.007 | [Cloud SQL pricing][sql], "Enterprise edition - general purpose machine series" |
| U8 | Same, high availability (regional) | $0.1004 per vCPU-hour, $0.017 per GiB-hour | $0.0826, $0.014 | same table |
| U9 | Cloud SQL SSD storage | zonal $0.2066, HA $0.4131 per GiB-month | zonal $0.17, HA $0.34 | [Cloud SQL pricing][sql], "Storage" and "HA storage" |
| U10 | Cloud SQL backups (used) | $0.0972 per GiB-month | $0.08 | same tables |
| U11 | Memorystore for Redis, M1 (1–4 GiB) | Basic $0.05954, Standard $0.07776 per GiB-hour | Basic $0.051, Standard $0.086 | [Memorystore for Redis pricing][redis], see the note below |
| U12 | Cloud Storage Standard, regional bucket | $0.023 per GiB-month | $0.020 | [Cloud Storage pricing][gcs], "Data storage" |
| U13 | Artifact Registry storage | $0.10 per GiB-month after 0.5 GiB free per billing account; same-region pulls free | same | [Artifact Registry pricing][ar] |
| U14 | Secret Manager | $0.06 per active secret version per location a month (6 free per billing account); $0.03 per 10,000 accesses (10,000 free) | same | [Secret Manager pricing][sm] |
| U15 | Cloud Scheduler | $0.10 per job a month; 3 jobs free per billing account | same | [Cloud Scheduler pricing][sched] |

[run]: https://cloud.google.com/run/pricing
[sql]: https://cloud.google.com/sql/pricing
[redis]: https://cloud.google.com/memorystore/docs/redis/pricing
[gcs]: https://cloud.google.com/storage/pricing
[ar]: https://cloud.google.com/artifact-registry/pricing
[sm]: https://cloud.google.com/secret-manager/pricing
[sched]: https://cloud.google.com/scheduler/pricing

Notes on the sources:

- **Memorystore (U11).** On 27 Nov the live page did not load: `/memorystore/docs/redis/pricing` redirects
  to `/memorystore/redis/pricing`, which answers "404. Page Not Found". The rates above come from the same
  official page as archived by the Internet Archive on 20 May 2026
  (`web.archive.org/web/20260520212115/https://cloud.google.com/memorystore/docs/redis/pricing`). They are
  the only rates in this file not read live on 27 Nov; the apply request re-reads them (section 9).
  **Re-read for the CTO's ruling 5, 27 Nov about 11:20 UTC: the live page still fails.**
  `/memorystore/docs/redis/pricing`, its `?hl=en` and `?hl=en-GB` forms and `/memorystore/pricing` all land on
  "404. Page Not Found" (the `docs.cloud.google.com` address redirects to the same). The pages that do load
  are other products (Memorystore for Valkey, Memorystore for Redis Cluster: node-based prices, not M1). The
  Cloud Billing Catalog API needs an API key or a signed-in identity, which this read does not use, and the
  public SKU explorer renders its table in the browser. So U11 stays on the archived rates, and **the
  Memorystore Standard M1 (Doha) and Basic M1 (Belgium) rates must be re-read live before the owner's cost
  yes** (section 9), from the Billing Catalog with the read-only plan identity if the page is still down.
- **Cloud Run in Doha is not a flat 1.2 × Belgium.** Instance-based billing and jobs are 1.2 ×, but
  request-based billing is 1.4 × (active) and worker pools 1.2 ×. An earlier draft of this page (commits
  1606fffd87 and 8b9ff16845 on `feat/decided-ops-infra-release-qa-r2-2026-11-26`) estimated every Doha
  Cloud Run rate as 1.2 × Belgium and priced worker pools at the instance-based rate. This version replaces
  it: Chatwoot's production ceiling moves from about $301 to about $281.
- **Cloud SQL and storage in Doha** are now read, not estimated: compute 1.215 ×, SSD 1.215 ×, backups
  1.215 × Belgium.
- The Cloud Run page's own worker-pool example (Belgium, 1 vCPU / 512 MiB, one instance all month, "$16.83
  without the free tier") is lower than its worker-pool table gives ($31.17). This page uses the table,
  the higher figure.
- Free tiers (Cloud Run, Secret Manager, Scheduler, Artifact Registry) are per billing account and already
  partly used by the scanner and gcp-app, so they are left out. They are worth about $5–15 a month.

- **Redis in-transit TLS (CTO ruling 3) adds no charge.** The pricing page's own list of price components
  (archived copy above) is service tier, provisioned capacity, region and replicas; in-transit encryption is
  not one. Google's in-transit encryption pages (read live 27 Nov) mention only processing overhead and a
  per-connection resource cost inside the instance, not a price. Re-check this line with U11 before the yes.

## 2. Assumptions

- **Sizes come from the code**, not from guesses: `infra/gcp-ops/envs/<env>.tfvars` for the platform, each
  app's `main.tf` for its services. The Cloud SQL Auth Proxy sidecar on every service, worker pool and job
  takes `cloud_sql_proxy_cpu` / `cloud_sql_proxy_memory` from the tfvars (lever 1): **staging 0.25 vCPU /
  256 MiB, production 1 vCPU / 256 MiB**.
- **Staging serves only while it is checked** (lever 3): `serve = {}` is staging's default, and an app is
  turned on for a check and off again after (`docs/runbooks/gcp-infra.md` §13.7). Assumed: **20 check hours
  per app a month** (two windows of about 10 hours: an upgrade rehearsal and one spot check), each app checked
  on its own, active the whole window (the ceiling rate). Logs and egress are kept at their full-month row as
  an upper bound.
- **Memorystore exists only while Chatwoot or Twenty serves** (lever 2): never for GlitchTip alone. On staging
  it is created for a Chatwoot or Twenty check and deleted with it, so it bills only those hours (U11 is a
  per-GiB-hour price); production keeps it once one of the two serves (deletion protection).
- **Sidecars bill like the app.** Cloud Run bills CPU and memory per instance, summed over its containers.
- **Request-based services** (Chatwoot web, Twenty server: `cpu_idle = true`, one minimum instance) are shown
  two ways: the **ceiling**, an agent connected all 730 hours (an open websocket is an open request, so it is
  an active hour), and a **working month**, 300 active hours (about ten hours a day, every day) and 430 idle
  hours at the idle rate. Neither app reaches its second instance at launch volumes.
- **Instance-based and worker pools** (GlitchTip, both workers) run all month: one figure.
- **Storage:** Cloud SQL starts at the provider's default 10 GiB with autoresize; Chatwoot and Twenty each add
  about 5 GiB in the first year. Buckets: GlitchTip about 5 GiB (90-day life), Chatwoot and Twenty about
  10 GiB each in production, 1 GiB of fake data in staging.
- **Images:** GlitchTip 6.2.6, Chatwoot v4.19.1, Twenty v2.57.1 and Cloud SQL Proxy 2.28.0 (`images.json`),
  about 2.3 GiB in all per project.
- **Network:** Direct VPC egress, private services access, no NAT, no load balancer, no public IP on Cloud SQL
  or Redis (`network.tf`, `database.tf`, `redis.tf`): nothing billed. Internet egress (staff browsers, SDK
  replies, Resend) and Cloud Logging stay small; each app carries $0.50–1.00 for them.
- **Secrets:** one version each, replicated in the data region only (one location). Accesses happen when an
  instance starts: far below 10,000 a month.

**What the CTO's access, Redis and database rulings of 27 Nov change in the money: nothing** (the cost levers
do, section 8). Ruling 1 (access) adds Cloudflare Access
applications on hosts the owner's Zero Trust account already covers (no Google Cloud line; the same staff
seats as the Ops hosts) and a few seconds to Chatwoot's daily job (the access check, inside C5). Ruling 2
(Twenty logic functions `LOCAL`) is no change. Ruling 3 (Redis TLS in production, AUTH off) has no charge
(section 1). Ruling 4 (database ownership in production) is a one-off SQL step by the owner. The totals in
section 7 change only by the levers, with U11 still to be re-read live.

## 3. The shared platform (paid from the first apply, whatever serves)

| # | Resource | Production: `academorix-ops`, Doha | USD | Staging: `academorix-ops-staging`, Doha | USD |
| --- | --- | --- | --- | --- | --- |
| P1 | Cloud SQL `academorix-ops`, PostgreSQL 16 Enterprise | `db-custom-2-7680` (2 vCPU, 7.5 GiB), HA: 730 × (2 × 0.1004 + 7.5 × 0.017) | 239.66 | `db-custom-1-3840` (1 vCPU, 3.75 GiB), zonal: 730 × (0.0413 + 3.75 × 0.007) | 49.31 |
| P2 | Its SSD | 10 GiB HA | 4.13 | 10 GiB zonal | 1.70 |
| P3 | Backups (14) and 7 days of point-in-time logs | about 10 GiB | 0.97 | about 5 GiB | 0.40 |
| P4 | Memorystore `academorix-ops`, **only while Chatwoot or Twenty serves** (lever 2) | Standard HA, 1 GiB: 730 × 0.07776 | 56.76 | Basic, 1 GiB: 730 × 0.051 a full month; 20 check hours: 20 × 0.051 = 1.02 | 37.23 |
| P5 | Secret `ops-resend-smtp-key` | 1 version | 0.06 | 1 version | 0.06 |
| P6 | Artifact Registry, the four ops repositories | about 2.3 GiB | 0.18 | about 2.3 GiB | 0.18 |
| P7 | VPC, subnet, private services range and peering; logs and egress | no NAT, no load balancer | about 1.00 | same | about 1.00 |
| | **Platform** | without Redis (nothing, or GlitchTip alone, serves) | **about 246** | without Redis (staging's default) | **about 53** |
| | | with Redis (Chatwoot or Twenty serves) | **about 303** | with Redis a full month | **about 90** |

Cloud SQL is 97 % of the production platform without Redis, 79 % with it. One HA instance carries all three
databases (ruling 2), so GlitchTip, Chatwoot and Twenty do not each pay for a database server.

## 4. GlitchTip (ACA-2121)

One Cloud Run service, instance-based (`cpu_idle = false`: its worker runs inside the web process), exactly
one instance, 1 vCPU / 1 GiB plus the sidecar (`infra/gcp-ops/glitchtip/main.tf`).

| # | Resource | Production (Doha) | USD | Staging (Doha) | USD |
| --- | --- | --- | --- | --- | --- |
| G1 | `academorix-glitchtip`, app container | 2,628,000 × (0.0000216 + 1 × 0.0000024) | 63.07 | 2,628,000 × (0.000018 + 0.000002) | 52.56 |
| G2 | Same, Auth Proxy sidecar (production 1 vCPU, staging 0.25 vCPU; 256 MiB) | 2,628,000 × (0.0000216 + 0.25 × 0.0000024) | 58.34 | 2,628,000 × (0.25 × 0.000018 + 0.25 × 0.000002) | 13.14 |
| G3 | Bucket `<project>-glitchtip-attachments` | about 5 GiB | 0.11 | about 5 GiB | 0.10 |
| G4 | Secret `glitchtip-secret-key` | 1 version | 0.06 | 1 version | 0.06 |
| G5 | Egress and logs | | 0.50 | | 0.50 |
| | **GlitchTip** | | **about 122** | a full month | **about 66** |

Its database lives in P2's first 10 GiB (90 days of events). GlitchTip does not use Redis, and serving it alone
creates none (lever 2). Staging serves it only for checks (lever 3): 20 hours cost 72,000 s × (0.000018 +
0.000002) + 72,000 × (0.25 × 0.000018 + 0.25 × 0.000002) = 1.44 + 0.36, about $2.30 with G5 (section 7).

## 5. Chatwoot (ACA-2119)

Web service request-based with one warm instance (1 to 2), Sidekiq worker pool with exactly one instance
(ruling 3: minimum 1), a daily retention job and its scheduler (`infra/gcp-ops/chatwoot/main.tf`).
Redis index 1 on P4 (which exists only while Chatwoot or Twenty serves); its database on P1. Staging columns
are a full month of serving with the 0.25 vCPU sidecar; staging actually serves only for checks (section 7).

| # | Resource | Production (Doha): ceiling / working month | Staging (Belgium), a full month: ceiling / working month |
| --- | --- | --- | --- |
| C1 | `academorix-chatwoot` web, app container, 1 vCPU / 2 GiB | 106.70 / 60.10 | 76.21 / 42.93 |
| C2 | Same, Auth Proxy sidecar, production 1 vCPU, staging 0.25 vCPU; 256 MiB | 90.60 / 44.01 | 17.41 / 9.09 |
| C3 | Worker pool `academorix-chatwoot-worker` (Sidekiq), 1 vCPU / 2 GiB, always one | 43.25 | 36.04 |
| C4 | Same, Auth Proxy sidecar | 36.43 | 8.20 |
| C5 | Job `academorix-chatwoot-retention` + sidecar, daily, about 5 minutes (30 × 300 s) | 0.44 | 0.24 |
| C6 | Cloud Scheduler `academorix-chatwoot-retention` | 0.10 | 0.10 |
| C7 | Bucket `<project>-chatwoot-storage` (Cloud Storage FUSE) | 0.23 (10 GiB) | 0.02 (1 GiB) |
| C8 | Five secrets (`chatwoot-secret-key-base`, `-hmac-token`, three `-ar-encryption-*`) | 0.30 | 0.30 |
| C9 | Database growth on P1, about 5 GiB in the first year | 2.07 (HA SSD) | 1.03 (zonal SSD: 5 × 0.2066) |
| C10 | Egress to agents and the widget, requests, logs | 1.00 | 1.00 |
| | **Chatwoot** | **about 281 / 188** | **about 140 / 99** |

How C1–C4 are worked (production; staging has the same shapes and, since 27 Nov, the same Doha rates):

- C1 ceiling: 2,628,000 × (0.0000336 + 2 × 0.0000035) = 106.70. Working month: 1,080,000 × 0.0000406 +
  1,548,000 × (0.0000035 + 2 × 0.0000035) = 43.85 + 16.25 = 60.10.
- C2 ceiling: 2,628,000 × (0.0000336 + 0.25 × 0.0000035) = 90.60. Working month: 1,080,000 × 0.000034475 +
  1,548,000 × 0.000004375 = 37.23 + 6.77 = 44.01.
- C3: 2,628,000 × (0.000013493 + 2 × 0.000001482) = 43.25. C4: 2,628,000 × (0.000013493 + 0.25 ×
  0.000001482) = 36.43.
- C5: 9,000 s × (0.0000216 + 2 × 0.0000024) + 9,000 × (0.0000216 + 0.25 × 0.0000024) = 0.24 + 0.20.

Staging with the 0.25 vCPU sidecar (Belgium): C2 2,628,000 × (0.25 × 0.000024 + 0.25 × 0.0000025) = 17.41;
working 1,080,000 × 0.000006625 + 1,548,000 × (0.25 × 0.0000025 + 0.25 × 0.0000025) = 7.16 + 1.94 = 9.09. C4
2,628,000 × (0.25 × 0.000011244 + 0.25 × 0.000001235) = 8.20. C5 9,000 × (0.000018 + 2 × 0.000002) + 9,000 ×
(0.25 × 0.000018 + 0.25 × 0.000002) = 0.20 + 0.05. A 20-hour check (72,000 s, active throughout): C1 2.09, C2
0.48, C3 0.99, C4 0.22, at most one retention run 0.01, the scheduler 0.10, C10 1.00: about $4.89, plus
Redis for the same hours, $1.02.

C3 and C4 do not move with agent hours: Sidekiq runs mail, notifications, file purges and Chatwoot's
scheduled jobs, so it never scales to zero.

## 6. Twenty (ACA-2122)

Server request-based with exactly one instance, worker pool with exactly one instance, free self-hosted
edition (no licence line), sign-up closed (`infra/gcp-ops/twenty/main.tf`). Redis on P4 (only while Chatwoot
or Twenty serves); its database on P1. Staging columns: a full month with the 0.25 vCPU sidecar, as in section 5.
No scheduler: the server registers Twenty's cron jobs and the worker runs them.

| # | Resource | Production (Doha): ceiling / working month | Staging (Belgium), a full month: ceiling / working month |
| --- | --- | --- | --- |
| T1 | `academorix-twenty` server, app container, 1 vCPU / 2 GiB | 106.70 / 60.10 | 76.21 / 42.93 |
| T2 | Same, Auth Proxy sidecar (production 1 vCPU, staging 0.25 vCPU) | 90.60 / 44.01 | 17.41 / 9.09 |
| T3 | Worker pool `academorix-twenty-worker`, 1 vCPU / 2 GiB, always one (mail, workflows and their `LOCAL` logic functions, calendar and mailbox sync, cron) | 43.25 | 36.04 |
| T4 | Same, Auth Proxy sidecar | 36.43 | 8.20 |
| T5 | Bucket `<project>-twenty-storage` (Cloud Storage FUSE) | 0.23 (10 GiB) | 0.02 (1 GiB) |
| T6 | Two secrets (`twenty-app-secret`, `twenty-encryption-key`) | 0.12 | 0.12 |
| T7 | Database growth on P1, about 5 GiB in the first year | 2.07 (HA SSD) | 1.03 (zonal SSD) |
| T8 | Egress, requests, logs | 1.00 | 1.00 |
| | **Twenty** | **about 280 / 187** | **about 140 / 98** |

T1–T4 are worked exactly as C1–C4 (same shapes); a 20-hour staging check is about $4.78 (T1–T4 and T8),
plus Redis for those hours, $1.02. Twenty's paid editions are never used (ruling 4), so there
is no licence cost.

## 7. Totals (with levers 1–3, DECIDED, CTO 27 Nov)

Each cell is the full sum of its rows: the platform (with Redis only when Chatwoot or Twenty serves), **every
app's data rows from the first apply** (buckets, secrets, database growth: production $5.19, staging $2.32;
the table before the levers counted an app's data rows only once it served, so a few dollars differ) and the
serving rows of the apps named. Production keeps the 1 vCPU sidecar (lever 1 there is a later change).

| What serves | Production, ceiling | Production, working month | Staging (20 check hours per app) |
| --- | --- | --- | --- |
| Nothing (production's first apply; staging's default month) | 251 | 251 | 55 |
| GlitchTip | 373 | 373 | 57 |
| GlitchTip + Chatwoot | 708 | 615 | 63 |
| GlitchTip + Chatwoot + Twenty | **986** | **800** | **69** |

How they are worked:

- Production: platform without Redis 246.00 + data rows 5.19 = 251.19; GlitchTip's serving rows (G1, G2, G5)
  121.91; Chatwoot brings Redis 56.76 and C1–C6 + C10 278.52 ceiling / 185.33 working; Twenty T1–T4 + T8
  277.98 / 184.79. All three: 986.36 / 799.98.
- Staging: platform without Redis 52.65 + data rows 2.32 = 54.97 a month with nothing serving; a 20-hour
  check adds GlitchTip 2.30, Chatwoot 4.89 + Redis 1.02, Twenty 4.78 + Redis 1.02 (Chatwoot and Twenty checked
  together share the Redis hours: $1 less). All three checked: 68.98.
- Staging left serving a whole month (a check that is not turned off) is the section 4–6 staging columns:
  all three with Redis, 52.65 + 2.32 + 37.23 + 66.20 + 139.20 + 138.86 = **about $436 ceiling, $353 working
  month**; every hour a staging app is left on costs about $0.09 (GlitchTip), $0.19 (Chatwoot) or $0.19
  (Twenty), plus $0.05 for Redis.

Both environments with all three apps: about **$1,055 a month at the ceiling, $869 in a working month**
(production 986 / 800 + staging 69), down from $1,597 / $1,278. Lever 1 in production later (a quarter vCPU
sidecar, once staging has proved it) would take about $228 (ceiling) / $158 (working month) more off
production: 758 / 642. Memorystore (P4, U11) is still on the archived rates and **must be re-read live before
the owner's cost yes** (section 1, section 9).

The yes the owner gives per app (production):

| Yes for | Adds per month (production) | Covers |
| --- | --- | --- |
| The first app (any) | platform without Redis and the data rows, about $251 | section 3 |
| GlitchTip | about $122 | section 4 |
| Chatwoot | about $188 (working month) to $281 (ceiling), plus Redis $57 if Twenty does not serve yet | section 5 |
| Twenty | about $187 (working month) to $280 (ceiling), plus Redis $57 if Chatwoot does not serve yet | section 6 |

### Before the levers (27 Nov morning, for comparison)

| What serves | Production, ceiling | Production, working month | Staging, ceiling | Staging, working month |
| --- | --- | --- | --- | --- |
| Nothing (first apply: platform and data layer only) | 303 | 303 | 90 | 90 |
| GlitchTip | 425 | 425 | 192 | 192 |
| GlitchTip + Chatwoot | 706 | 613 | 402 | 335 |
| GlitchTip + Chatwoot + Twenty | 986 | 800 | 611 | 478 |

Both environments with all three apps: about $1,597 a month at the ceiling, $1,278 in a working month.

## 8. Cost levers

Levers 1–3 are **DECIDED (CTO, 27 Nov)**; they only lower cost and change no design. Lever 4 stays open.

1. **Sidecar CPU — DECIDED for staging; production is a separate, later change.** `cloud_sql_proxy_cpu` (no
   default) is `"0.25"` in `envs/staging.tfvars` and `"1"` in `envs/production.tfvars`; `cloud_sql_proxy_memory`
   is `"256Mi"` in both. Cloud Run's rules for a CPU limit below 1 ([Configure CPU limits for services][cpu]):
   at most 512 MiB of memory below 0.5 vCPU (1 GiB below 1 vCPU), steps of 0.01 from 0.08; the root's
   validation enforces both. The stricter rules on that page (concurrency 1, request-based billing, the first
   generation environment) are written for an instance whose CPU is below 1; every ops instance keeps its
   1 vCPU app container beside the sidecar (1.25 vCPU in all), and Cloud Run's own instance page says each
   container may take a fraction as long as the instance's sum is at least 1 vCPU ([Configure CPU limits
   for instances][cpu-instances]). No Cloud Run page states the sidecar case outright, so **the first staging
   apply with a serving app is the proof**: if Cloud Run refuses 0.25 there, the smallest value it accepts
   goes into `envs/staging.tfvars` and this section. Then watch the proxy's startup probe and connection errors
   for a week; production follows in its own pull request (about $158 a month off a working month).
2. **Redis only when needed — DECIDED, both environments.** `google_redis_instance.ops` has `count =
   local.redis_needed ? 1 : 0`, where `redis_needed` is `serve.chatwoot || serve.twenty`: nothing serving, or
   GlitchTip alone, creates no Memorystore (production $56.76, staging $37.23 a month). Chatwoot and Twenty
   refuse to serve without it. TLS is unaffected: it is fixed when the instance is created, whenever that is.
   Production keeps deletion protection (turning both apps off never deletes a running Redis there); staging
   has none, so the instance goes with the last Chatwoot or Twenty check.
3. **Staging serves only while it is being checked — DECIDED.** Staging's `serve` is `{}` by default; to check
   an app, turn it on, apply, check, turn it off, apply (`docs/runbooks/gcp-infra.md` §13.7). Only the running
   services go: the database, bucket and secret names stay (`app-base` does not depend on `serve`), and staging's
   services, worker pools and job have no deletion protection so the apply can remove them. Production's keep it.
4. **Committed use** once the sizes are proven: Cloud SQL 1 year saves 25 % of P1 (about $60), Cloud Run 1 year
   about 17 % (the "Cloud Run CUD - 1 Year" column on the same pricing page). Not decided.
   *Recommendation: not yet. After two to three months of production use, a 1-year Cloud SQL commitment on
   the size actually used (the single biggest line); no Cloud Run commitment until lever 1 is settled in
   production and the working-month hours are measured.*

[cpu]: https://cloud.google.com/run/docs/configuring/services/cpu
[cpu-instances]: https://cloud.google.com/run/docs/configuring/instances/cpu

## 9. Before the production apply

The apply request (CI, `infra-gcp.yml`, job `apply-ops-production`) carries this page's rows re-read on the
day from the pricing pages above or the Cloud Billing Catalog API with the read-only plan identity, for:
Cloud Run instance-based, request-based (active and idle), jobs and worker pools; Cloud SQL Enterprise HA
vCPU, memory, SSD and backups; Memorystore Standard M1 (live page, not the archive); Cloud Storage Standard;
Secret Manager; Cloud Scheduler. The same re-read prices the staging rows (Doha since 27 Nov; zonal Cloud SQL
and Memorystore Basic instead of HA and Standard). If an app's production total moves by more than 10 % from section 7, the
request says so and waits for the owner's word again. The owner sets `GCP_OPS_PRODUCTION_APPLY_OK` only after
his yes (`docs/runbooks/gcp-infra.md` §13.3).
