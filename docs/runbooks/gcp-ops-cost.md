# Ops tools on Google Cloud: bill of materials and cost (ACA-2121, ACA-2119, ACA-2122)

Status: **costed plan, nothing applied.** This is the bill of materials for the ops root `infra/gcp-ops`
(CTO rulings 1–2 and 7, 27 Nov; the later access, Redis and database rulings of 27 Nov change no figure, see
the note before section 3), sized from the code on `feat/infra-gcp-ops-apps-2026-11-27`:
GlitchTip (d569a2f4f7), Chatwoot (0ec89d7be1), Twenty (c80354b073), bootstrap and CI (936c82b276). It
covers the shared platform (network, one Cloud SQL instance, one Memorystore Redis, the Resend key) and,
per app, the database, bucket, secret names and the Cloud Run services an app gets with `serve.<app> = true`.

**The owner says yes per app before its production apply** (ruling 7). Each yes covers the app's section
below; the first yes also covers the platform (section 3). `serve` is empty in both tfvars today, so a
first apply creates only the platform and the per-app data layer (section 3 and the "always" rows).

All figures are USD list prices before tax, with no committed-use discount and no free tier. A month is 730
hours (2,628,000 s). Totals are rounded to the dollar; rows to the cent.

## 1. Unit prices (official GCP pricing pages, read 27 Nov 2026)

Each pricing page has a region selector. The tables below were read for **Doha (`me-central1`)**,
production, and **Belgium (`europe-west1`)**, staging, from the region tables embedded in the page (the
same data the selector shows).

| # | Item | Doha `me-central1` | Belgium `europe-west1` | Source |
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
  app's `main.tf` for its services. The Cloud SQL Auth Proxy sidecar is the module default, 1 vCPU / 256 MiB,
  on every service, worker pool and job (`infra/gcp-modules/cloud-run-*/variables.tf`).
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

**What the CTO's rulings of 27 Nov change in the money: nothing.** Ruling 1 (access) adds Cloudflare Access
applications on hosts the owner's Zero Trust account already covers (no Google Cloud line; the same staff
seats as the Ops hosts) and a few seconds to Chatwoot's daily job (the access check, inside C5). Ruling 2
(Twenty logic functions `LOCAL`) is no change. Ruling 3 (Redis TLS in production, AUTH off) has no charge
(section 1). Ruling 4 (database ownership in production) is a one-off SQL step by the owner. The totals in
section 7 therefore stand as computed on 27 Nov, with U11 still to be re-read live.

## 3. The shared platform (paid from the first apply, whatever serves)

| # | Resource | Production: `academorix-ops`, Doha | USD | Staging: `academorix-staging`, Belgium | USD |
| --- | --- | --- | --- | --- | --- |
| P1 | Cloud SQL `academorix-ops`, PostgreSQL 16 Enterprise | `db-custom-2-7680` (2 vCPU, 7.5 GiB), HA: 730 × (2 × 0.1004 + 7.5 × 0.017) | 239.66 | `db-custom-1-3840` (1 vCPU, 3.75 GiB), zonal: 730 × (0.0413 + 3.75 × 0.007) | 49.31 |
| P2 | Its SSD | 10 GiB HA | 4.13 | 10 GiB zonal | 1.70 |
| P3 | Backups (14) and 7 days of point-in-time logs | about 10 GiB | 0.97 | about 5 GiB | 0.40 |
| P4 | Memorystore `academorix-ops` | Standard HA, 1 GiB: 730 × 0.07776 | 56.76 | Basic, 1 GiB: 730 × 0.051 | 37.23 |
| P5 | Secret `ops-resend-smtp-key` | 1 version | 0.06 | 1 version | 0.06 |
| P6 | Artifact Registry, the four ops repositories | about 2.3 GiB | 0.18 | about 2.3 GiB | 0.18 |
| P7 | VPC, subnet, private services range and peering; logs and egress | no NAT, no load balancer | about 1.00 | same | about 1.00 |
| | **Platform** | | **about 303** | | **about 90** |

Cloud SQL is 79 % of the production platform. One HA instance carries all three databases (ruling 2), so
GlitchTip, Chatwoot and Twenty do not each pay for a database server.

## 4. GlitchTip (ACA-2121)

One Cloud Run service, instance-based (`cpu_idle = false`: its worker runs inside the web process), exactly
one instance, 1 vCPU / 1 GiB plus the sidecar (`infra/gcp-ops/glitchtip/main.tf`).

| # | Resource | Production (Doha) | USD | Staging (Belgium) | USD |
| --- | --- | --- | --- | --- | --- |
| G1 | `academorix-glitchtip`, app container | 2,628,000 × (0.0000216 + 1 × 0.0000024) | 63.07 | 2,628,000 × (0.000018 + 0.000002) | 52.56 |
| G2 | Same, Auth Proxy sidecar | 2,628,000 × (0.0000216 + 0.25 × 0.0000024) | 58.34 | 2,628,000 × (0.000018 + 0.25 × 0.000002) | 48.62 |
| G3 | Bucket `<project>-glitchtip-attachments` | about 5 GiB | 0.11 | about 5 GiB | 0.10 |
| G4 | Secret `glitchtip-secret-key` | 1 version | 0.06 | 1 version | 0.06 |
| G5 | Egress and logs | | 0.50 | | 0.50 |
| | **GlitchTip** | | **about 122** | | **about 102** |

Its database lives in P2's first 10 GiB (90 days of events). GlitchTip does not use Redis.

## 5. Chatwoot (ACA-2119)

Web service request-based with one warm instance (1 to 2), Sidekiq worker pool with exactly one instance
(ruling 3: minimum 1), a daily retention job and its scheduler (`infra/gcp-ops/chatwoot/main.tf`).
Redis index 1 on P4; its database on P1.

| # | Resource | Production (Doha): ceiling / working month | Staging (Belgium): ceiling / working month |
| --- | --- | --- | --- |
| C1 | `academorix-chatwoot` web, app container, 1 vCPU / 2 GiB | 106.70 / 60.10 | 76.21 / 42.93 |
| C2 | Same, Auth Proxy sidecar, 1 vCPU / 256 MiB | 90.60 / 44.01 | 64.71 / 31.43 |
| C3 | Worker pool `academorix-chatwoot-worker` (Sidekiq), 1 vCPU / 2 GiB, always one | 43.25 | 36.04 |
| C4 | Same, Auth Proxy sidecar | 36.43 | 30.36 |
| C5 | Job `academorix-chatwoot-retention` + sidecar, daily, about 5 minutes (30 × 300 s) | 0.44 | 0.36 |
| C6 | Cloud Scheduler `academorix-chatwoot-retention` | 0.10 | 0.10 |
| C7 | Bucket `<project>-chatwoot-storage` (Cloud Storage FUSE) | 0.23 (10 GiB) | 0.02 (1 GiB) |
| C8 | Five secrets (`chatwoot-secret-key-base`, `-hmac-token`, three `-ar-encryption-*`) | 0.30 | 0.30 |
| C9 | Database growth on P1, about 5 GiB in the first year | 2.07 | 0.85 |
| C10 | Egress to agents and the widget, requests, logs | 1.00 | 1.00 |
| | **Chatwoot** | **about 281 / 188** | **about 210 / 143** |

How C1–C4 are worked (production; staging uses the Belgium rates the same way):

- C1 ceiling: 2,628,000 × (0.0000336 + 2 × 0.0000035) = 106.70. Working month: 1,080,000 × 0.0000406 +
  1,548,000 × (0.0000035 + 2 × 0.0000035) = 43.85 + 16.25 = 60.10.
- C2 ceiling: 2,628,000 × (0.0000336 + 0.25 × 0.0000035) = 90.60. Working month: 1,080,000 × 0.000034475 +
  1,548,000 × 0.000004375 = 37.23 + 6.77 = 44.01.
- C3: 2,628,000 × (0.000013493 + 2 × 0.000001482) = 43.25. C4: 2,628,000 × (0.000013493 + 0.25 ×
  0.000001482) = 36.43.
- C5: 9,000 s × (0.0000216 + 2 × 0.0000024) + 9,000 × (0.0000216 + 0.25 × 0.0000024) = 0.24 + 0.20.

C3 and C4 do not move with agent hours: Sidekiq runs mail, notifications, file purges and Chatwoot's
scheduled jobs, so it never scales to zero.

## 6. Twenty (ACA-2122)

Server request-based with exactly one instance, worker pool with exactly one instance, free self-hosted
edition (no licence line), sign-up closed (`infra/gcp-ops/twenty/main.tf`). Redis on P4; its database on P1.
No scheduler: the server registers Twenty's cron jobs and the worker runs them.

| # | Resource | Production (Doha): ceiling / working month | Staging (Belgium): ceiling / working month |
| --- | --- | --- | --- |
| T1 | `academorix-twenty` server, app container, 1 vCPU / 2 GiB | 106.70 / 60.10 | 76.21 / 42.93 |
| T2 | Same, Auth Proxy sidecar | 90.60 / 44.01 | 64.71 / 31.43 |
| T3 | Worker pool `academorix-twenty-worker`, 1 vCPU / 2 GiB, always one (mail, workflows and their `LOCAL` logic functions, calendar and mailbox sync, cron) | 43.25 | 36.04 |
| T4 | Same, Auth Proxy sidecar | 36.43 | 30.36 |
| T5 | Bucket `<project>-twenty-storage` (Cloud Storage FUSE) | 0.23 (10 GiB) | 0.02 (1 GiB) |
| T6 | Two secrets (`twenty-app-secret`, `twenty-encryption-key`) | 0.12 | 0.12 |
| T7 | Database growth on P1, about 5 GiB in the first year | 2.07 | 0.85 |
| T8 | Egress, requests, logs | 1.00 | 1.00 |
| | **Twenty** | **about 280 / 187** | **about 209 / 143** |

T1–T4 are worked exactly as C1–C4 (same shapes). Twenty's paid editions are never used (ruling 4), so there
is no licence cost.

## 7. Totals

| What serves | Production, ceiling | Production, working month | Staging, ceiling | Staging, working month |
| --- | --- | --- | --- | --- |
| Nothing (first apply: platform and data layer only) | 303 | 303 | 90 | 90 |
| GlitchTip | 425 | 425 | 192 | 192 |
| GlitchTip + Chatwoot | 706 | 613 | 402 | 335 |
| GlitchTip + Chatwoot + Twenty | **986** | **800** | **611** | **478** |

Both environments with all three apps: about **$1,597 a month at the ceiling, $1,278 in a working month**.

The yes the owner gives per app (production):

| Yes for | Adds per month (production) | Covers |
| --- | --- | --- |
| The first app (any) | platform, about $303 | section 3 |
| GlitchTip | about $122 | section 4 |
| Chatwoot | about $188 (working month) to $281 (ceiling) | section 5 |
| Twenty | about $187 (working month) to $280 (ceiling) | section 6 |

## 8. Ways to lower it (each a later, separate change; none is decided here)

The levers stay **undecided** (the owner's and the CTO's call). Each carries the builder's recommendation,
for the decision only.

1. **Sidecar CPU.** Every Auth Proxy sidecar asks for a whole vCPU. At `cloud_sql_proxy.cpu = "0.25"` the
   production month drops by about $158 (working month; GlitchTip $42.57, Chatwoot web $31.28 and worker
   $26.59, Twenty the same) and staging by about $124. Staging proves first that a quarter vCPU is accepted
   beside each app and holds the connections; the design does not change.
   *Recommendation: yes, the largest saving with no design change. Try it on staging with the first app,
   watch the proxy's startup probe and connection errors for a week, then the same value in production.*
2. **Redis only when needed.** `redis.tf` has no `count`, so a GlitchTip-only apply pays P4 ($56.76 / $37.23)
   with no user. Gating it on `serve.chatwoot || serve.twenty` removes that until the second app serves.
   *Recommendation: yes only if GlitchTip goes live more than about a month before Chatwoot or Twenty;
   otherwise no (one more condition in the code for a saving under $60). TLS is unaffected: it is fixed when
   the instance is created, whenever that is. Never as a way to delete a running Redis (deletion protection
   stays on).*
3. **Staging serves only while it is being checked.** Staging's app lines exist only with `serve.<app>`; turning
   an app off in staging after its checks saves its whole staging line (GlitchTip $102, Chatwoot $143–210,
   Twenty $143–209) and keeps its database, bucket and secret names.
   *Recommendation: yes for Chatwoot and Twenty once their staging checks pass (turned on again for each
   upgrade rehearsal); keep staging GlitchTip on while the staging apps send it their errors.*
4. **Committed use** once the sizes are proven: Cloud SQL 1 year saves 25 % of P1 (about $60), Cloud Run 1 year
   about 17 % (the "Cloud Run CUD - 1 Year" column on the same pricing page).
   *Recommendation: not yet. After two to three months of production use, a 1-year Cloud SQL commitment on
   the size actually used (the single biggest line); no Cloud Run commitment until lever 1 is settled and the
   working-month hours are measured.*

## 9. Before the production apply

The apply request (CI, `infra-gcp.yml`, job `apply-ops-production`) carries this page's rows re-read on the
day from the pricing pages above or the Cloud Billing Catalog API with the read-only plan identity, for:
Cloud Run instance-based, request-based (active and idle), jobs and worker pools; Cloud SQL Enterprise HA
vCPU, memory, SSD and backups; Memorystore Standard M1 (live page, not the archive); Cloud Storage Standard;
Secret Manager; Cloud Scheduler. If an app's production total moves by more than 10 % from section 7, the
request says so and waits for the owner's word again. The owner sets `GCP_OPS_PRODUCTION_APPLY_OK` only after
his yes (`docs/runbooks/gcp-infra.md` §13.3).
