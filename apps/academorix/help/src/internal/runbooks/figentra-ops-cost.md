# Ops tools on Google Cloud: bill of materials and cost (ACA-2121, ACA-2119, ACA-2122)

Status: **costed plan, nothing applied. Production only** (owner decision 27 Nov: no staging ops infra; staging
apps use the production instances, a GlitchTip project per environment and a separate Chatwoot test inbox, at
no extra infrastructure cost). This is the bill of materials for the ops root `infra/figentra-ops` (CTO rulings
1–2 and 7, 27 Nov; the later access, Redis and database rulings of 27 Nov change no figure, see the note before
section 3), sized from the code on `feat/infra-figentra-ops-apps-2026-11-27`: GlitchTip (d569a2f4f7), Chatwoot
(0ec89d7be1), Twenty (c80354b073), bootstrap and CI (936c82b276). It covers the shared platform (network, one
Cloud SQL instance, one Memorystore Redis, the Resend key) and, per app, the database, bucket, secret names and
the Cloud Run services an app gets with `serve.<app> = true`.

**Cost levers.** Lever 2 (Memorystore only while Chatwoot or Twenty serves) is DECIDED (CTO, 27 Nov) and in the
code. The staging levers (a quarter-vCPU sidecar proved on staging first; staging apps serving only while
checked) went with staging; production keeps the 1 vCPU sidecar (section 8).

**The owner says yes per app before its production apply** (ruling 7). Each yes covers the app's section
below; the first yes also covers the platform (section 3). `serve` is empty in the tfvars today, so a first
apply creates only the platform and the per-app data layer (section 3 and the "always" rows).

All figures are USD list prices before tax, with no committed-use discount and no free tier. A month is 730
hours (2,628,000 s). Totals are rounded to the dollar; rows to the cent.

## 1. Unit prices (official GCP pricing pages, read 27 Nov 2026)

Each pricing page has a region selector. The table below was read for **Doha (`me-central1`)** from the region
tables embedded in the page (the same data the selector shows).

| # | Item | Doha `me-central1` | Source |
| --- | --- | --- | --- |
| U1 | Cloud Run, services with instance-based billing (CPU always allocated) | $0.0000216 per vCPU-s, $0.0000024 per GiB-s | [Cloud Run pricing][run], "Services (Instance-based billing)"; Doha is listed under Tier 2 |
| U2 | Cloud Run, services with request-based billing (`cpu_idle = true`), active | $0.0000336 per vCPU-s, $0.0000035 per GiB-s | [Cloud Run pricing][run], "Services (requests-based billing)" |
| U3 | Same, idle time of a minimum instance | $0.0000035 per vCPU-s and per GiB-s | same table |
| U4 | Same, requests | $0.40 per million | same table |
| U5 | Cloud Run jobs | $0.0000216 per vCPU-s, $0.0000024 per GiB-s | [Cloud Run pricing][run], "Jobs" |
| U6 | Cloud Run worker pools | $0.000013493 per vCPU-s, $0.000001482 per GiB-s | [Cloud Run pricing][run], "Worker pools" |
| U7 | Cloud SQL Enterprise, general-purpose machines (`db-custom-*`), zonal | $0.0502 per vCPU-hour, $0.0085 per GiB-hour | [Cloud SQL pricing][sql], "Enterprise edition - general purpose machine series" |
| U8 | Same, high availability (regional) | $0.1004 per vCPU-hour, $0.017 per GiB-hour | same table |
| U9 | Cloud SQL SSD storage | HA $0.4131 per GiB-month | [Cloud SQL pricing][sql], "HA storage" |
| U10 | Cloud SQL backups (used) | $0.0972 per GiB-month | same tables |
| U11 | Memorystore for Redis, M1 (1–4 GiB) | Standard $0.07776 per GiB-hour | [Memorystore for Redis pricing][redis], see the note below |
| U12 | Cloud Storage Standard, regional bucket | $0.023 per GiB-month | [Cloud Storage pricing][gcs], "Data storage" |
| U13 | Artifact Registry storage | $0.10 per GiB-month after 0.5 GiB free per billing account; same-region pulls free | [Artifact Registry pricing][ar] |
| U14 | Secret Manager | $0.06 per active secret version per location a month (6 free per billing account); $0.03 per 10,000 accesses (10,000 free) | [Secret Manager pricing][sm] |
| U15 | Cloud Scheduler | $0.10 per job a month; 3 jobs free per billing account | [Cloud Scheduler pricing][sched] |

[run]: https://cloud.google.com/run/pricing
[sql]: https://cloud.google.com/sql/pricing
[redis]: https://cloud.google.com/memorystore/docs/redis/pricing
[gcs]: https://cloud.google.com/storage/pricing
[ar]: https://cloud.google.com/artifact-registry/pricing
[sm]: https://cloud.google.com/secret-manager/pricing
[sched]: https://cloud.google.com/scheduler/pricing

Notes on the sources:

- **Memorystore (U11).** On 27 Nov the live page did not load: `/memorystore/docs/redis/pricing` redirects
  to `/memorystore/redis/pricing`, which answers "404. Page Not Found". The rate above comes from the same
  official page as archived by the Internet Archive on 20 May 2026
  (`web.archive.org/web/20260520212115/https://cloud.google.com/memorystore/docs/redis/pricing`). It is the
  only rate in this file not read live on 27 Nov; the apply request re-reads it (section 9). **Re-read for the
  CTO's ruling 5, 27 Nov about 11:20 UTC: the live page still fails** (every address of it lands on "404. Page
  Not Found"; the pages that load are other products: Memorystore for Valkey, Memorystore for Redis Cluster).
  The Cloud Billing Catalog API needs an API key or a signed-in identity, which this read does not use, and the
  public SKU explorer renders its table in the browser. So U11 stays on the archived rate, and **the
  Memorystore Standard M1 (Doha) rate must be re-read live before the owner's cost yes** (section 9), from the
  Billing Catalog with the read-only plan identity if the page is still down.
- **Cloud Run in Doha is not a flat 1.2 × Belgium.** Instance-based billing and jobs are 1.2 ×, but
  request-based billing is 1.4 × (active) and worker pools 1.2 ×. An earlier draft of this page estimated every
  Doha Cloud Run rate as 1.2 × Belgium and priced worker pools at the instance-based rate; this version replaces
  it.
- **Cloud SQL and storage in Doha** are read, not estimated.
- The Cloud Run page's own worker-pool example (Belgium, 1 vCPU / 512 MiB, one instance all month, "$16.83
  without the free tier") is lower than its worker-pool table gives. This page uses the table, the higher figure.
- Free tiers (Cloud Run, Secret Manager, Scheduler, Artifact Registry) are per billing account and already
  partly used by the scanner and gcp-app, so they are left out. They are worth about $5–15 a month.
- **Redis in-transit TLS (CTO ruling 3) adds no charge.** The pricing page's own list of price components
  (archived copy above) is service tier, provisioned capacity, region and replicas; in-transit encryption is
  not one. Google's in-transit encryption pages (read live 27 Nov) mention only processing overhead and a
  per-connection resource cost inside the instance, not a price. Re-check this line with U11 before the yes.

## 2. Assumptions

- **Sizes come from the code**, not from guesses: `infra/figentra-ops/envs/production.tfvars` for the platform, each
  app's `main.tf` for its services. The Cloud SQL Auth Proxy sidecar on every service, worker pool and job
  takes `cloud_sql_proxy_cpu` / `cloud_sql_proxy_memory` from the tfvars: **1 vCPU / 256 MiB**.
- **Memorystore exists only while Chatwoot or Twenty serves** (lever 2): never for GlitchTip alone; once one of
  the two serves it is kept (deletion protection).
- **Sidecars bill like the app.** Cloud Run bills CPU and memory per instance, summed over its containers.
- **Request-based services** (Chatwoot web, Twenty server: `cpu_idle = true`, one minimum instance) are shown
  two ways: the **ceiling**, an agent connected all 730 hours (an open websocket is an open request, so it is
  an active hour), and a **working month**, 300 active hours (about ten hours a day, every day) and 430 idle
  hours at the idle rate. Neither app reaches its second instance at launch volumes.
- **Instance-based and worker pools** (GlitchTip, both workers) run all month: one figure.
- **Staging traffic** (staging apps' error events to GlitchTip's staging project, the staging widget's test
  inbox) rides on the same instances; at launch volumes it moves no row above.
- **Storage:** Cloud SQL starts at the provider's default 10 GiB with autoresize; Chatwoot and Twenty each add
  about 5 GiB in the first year. Buckets: GlitchTip about 5 GiB (90-day life), Chatwoot and Twenty about
  10 GiB each.
- **Images:** GlitchTip 6.2.6, Chatwoot v4.19.1, Twenty v2.57.1 and Cloud SQL Proxy 2.28.0 (`images.json`),
  about 2.3 GiB in all.
- **Network:** Direct VPC egress, private services access, no NAT, no public IP on Cloud SQL or Redis
  (`network.tf`, `database.tf`, `redis.tf`): nothing billed. The public way in is the load balancer (section 3a). Internet egress (staff browsers, SDK replies,
  Resend) and Cloud Logging stay small; each app carries $0.50–1.00 for them.
- **Secrets:** one version each, replicated in the data region only (one location). Accesses happen when an
  instance starts: far below 10,000 a month.

**What the CTO's access, Redis and database rulings of 27 Nov change in the money: nothing.** Ruling 1
(access) adds Cloudflare Access applications on hosts the owner's Zero Trust account already covers (no Google
Cloud line; the same staff seats as the Ops hosts) and a few seconds to Chatwoot's daily job (the access check,
inside C5). Ruling 2 (Twenty logic functions `LOCAL`) is no change. Ruling 3 (Redis TLS, AUTH off) has no
charge (section 1). Ruling 4 (database ownership) is a one-off SQL step by the owner.

## 3. The shared platform (paid from the first apply, whatever serves)

| # | Resource | Production: `figentra-ops`, Doha | USD |
| --- | --- | --- | --- |
| P1 | Cloud SQL `figentra-ops`, PostgreSQL 16 Enterprise | `db-custom-2-7680` (2 vCPU, 7.5 GiB), HA: 730 × (2 × 0.1004 + 7.5 × 0.017) | 239.66 |
| P2 | Its SSD | 10 GiB HA | 4.13 |
| P3 | Backups (14) and 7 days of point-in-time logs | about 10 GiB | 0.97 |
| P4 | Memorystore `figentra-ops`, **only while Chatwoot or Twenty serves** (lever 2) | Standard HA, 1 GiB: 730 × 0.07776 | 56.76 |
| P5 | Secret `ops-resend-smtp-key` | 1 version | 0.06 |
| P6 | Artifact Registry, the four ops repositories | about 2.3 GiB | 0.18 |
| P7 | VPC, subnet, private services range and peering; logs and egress | no NAT | about 1.00 |
| | **Platform** | without Redis (nothing, or GlitchTip alone, serves) | **about 246** |
| | | with Redis (Chatwoot or Twenty serves) | **about 303** |

Cloud SQL is 97 % of the platform without Redis, 79 % with it. One HA instance carries all three databases
(ruling 2), so GlitchTip, Chatwoot and Twenty do not each pay for a database server.

## 3a. The load-balancer path (CTO, 27 Nov): estimates, **unverified**

`infra/figentra-ops/lb.tf`: one global external HTTPS load balancer for all three hosts, Cloud Armor allowing
Cloudflare's ranges only, a Google-managed certificate per host. The rows below are **estimates from list
prices as remembered, not read from the pricing pages on 27 Nov**; the apply request re-reads them (section 9)
from [Cloud Load Balancing pricing][lbp], [Cloud Armor pricing][armor] and [Certificate Manager pricing][cm].

| # | Resource | Production (Doha), estimate | USD, **unverified** |
| --- | --- | --- | --- |
| L1 | Global forwarding rule `figentra-ops-https` (`EXTERNAL_MANAGED`, the first 5 rules are one price) | 730 × about 0.025 per hour | about 18.25 |
| L2 | Load balancer data processing (inbound and outbound through the proxy) | about 50 GiB a month × about 0.008–0.012 per GiB | about 0.60 |
| L3 | Cloud Armor (Standard): one policy, four rules (three allow, one deny), requests | about 5 + 4 × 1, plus about 0.75 per million requests | about 10.00 |
| L4 | Certificate Manager: three Google-managed certificates and DNS authorizations | at most about 0.20 each a month, possibly inside a free allowance | at most 0.60 |
| L5 | Global static IPv4 address `figentra-ops-lb` | no charge while a forwarding rule uses it | 0.00 |
| | **Load-balancer path** | from the first app that serves (L4 from the first apply) | **about 29** |

L1–L3 and L5 exist only while at least one app serves (`local.lb_on`), so a first apply with nothing serving
bills L4 only. Cloudflare's side (proxied DNS, Access) is on the Figentra Cloudflare account and adds no
Google Cloud line.

[lbp]: https://cloud.google.com/vpc/network-pricing#lb
[armor]: https://cloud.google.com/armor/pricing
[cm]: https://cloud.google.com/certificate-manager/pricing

## 4. GlitchTip (ACA-2121)

One Cloud Run service, instance-based (`cpu_idle = false`: its worker runs inside the web process), exactly
one instance, 1 vCPU / 1 GiB plus the sidecar (`infra/figentra-ops/glitchtip/main.tf`). One instance serves every
environment: a GlitchTip project per Academorix app and environment.

| # | Resource | Production (Doha) | USD |
| --- | --- | --- | --- |
| G1 | `figentra-glitchtip`, app container | 2,628,000 × (0.0000216 + 1 × 0.0000024) | 63.07 |
| G2 | Same, Auth Proxy sidecar (1 vCPU / 256 MiB) | 2,628,000 × (0.0000216 + 0.25 × 0.0000024) | 58.34 |
| G3 | Bucket `<project>-glitchtip-attachments` | about 5 GiB | 0.11 |
| G4 | Secret `glitchtip-secret-key` | 1 version | 0.06 |
| G5 | Egress and logs | | 0.50 |
| | **GlitchTip** | | **about 122** |

Its database lives in P2's first 10 GiB (90 days of events). GlitchTip does not use Redis, and serving it alone
creates none (lever 2).

## 5. Chatwoot (ACA-2119)

Web service request-based with one warm instance (1 to 2), Sidekiq worker pool with exactly one instance
(ruling 3: minimum 1), a daily retention job and its scheduler (`infra/figentra-ops/chatwoot/main.tf`).
Redis index 1 on P4 (which exists only while Chatwoot or Twenty serves); its database on P1.

| # | Resource | Production (Doha): ceiling / working month |
| --- | --- | --- |
| C1 | `figentra-chatwoot` web, app container, 1 vCPU / 2 GiB | 106.70 / 60.10 |
| C2 | Same, Auth Proxy sidecar, 1 vCPU / 256 MiB | 90.60 / 44.01 |
| C3 | Worker pool `figentra-chatwoot-worker` (Sidekiq), 1 vCPU / 2 GiB, always one | 43.25 |
| C4 | Same, Auth Proxy sidecar | 36.43 |
| C5 | Job `figentra-chatwoot-retention` + sidecar, daily, about 5 minutes (30 × 300 s) | 0.44 |
| C6 | Cloud Scheduler `figentra-chatwoot-retention` | 0.10 |
| C7 | Bucket `<project>-chatwoot-storage` (Cloud Storage FUSE) | 0.23 (10 GiB) |
| C8 | Five secrets (`chatwoot-secret-key-base`, `-hmac-token`, three `-ar-encryption-*`) | 0.30 |
| C9 | Database growth on P1, about 5 GiB in the first year | 2.07 (HA SSD) |
| C10 | Egress to agents and the widget, requests, logs | 1.00 |
| | **Chatwoot** | **about 281 / 188** |

How C1–C4 are worked:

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
edition (no licence line), sign-up closed (`infra/figentra-ops/twenty/main.tf`). Redis on P4 (only while Chatwoot
or Twenty serves); its database on P1. No scheduler: the server registers Twenty's cron jobs and the worker
runs them.

| # | Resource | Production (Doha): ceiling / working month |
| --- | --- | --- |
| T1 | `figentra-twenty` server, app container, 1 vCPU / 2 GiB | 106.70 / 60.10 |
| T2 | Same, Auth Proxy sidecar (1 vCPU) | 90.60 / 44.01 |
| T3 | Worker pool `figentra-twenty-worker`, 1 vCPU / 2 GiB, always one (mail, workflows and their `LOCAL` logic functions, calendar and mailbox sync, cron) | 43.25 |
| T4 | Same, Auth Proxy sidecar | 36.43 |
| T5 | Bucket `<project>-twenty-storage` (Cloud Storage FUSE) | 0.23 (10 GiB) |
| T6 | Two secrets (`twenty-app-secret`, `twenty-encryption-key`) | 0.12 |
| T7 | Database growth on P1, about 5 GiB in the first year | 2.07 (HA SSD) |
| T8 | Egress, requests, logs | 1.00 |
| | **Twenty** | **about 280 / 187** |

T1–T4 are worked exactly as C1–C4 (same shapes). Twenty's paid editions are never used (ruling 4), so there
is no licence cost.

## 7. Totals (production only)

Each cell is the full sum of its rows: the platform (with Redis only when Chatwoot or Twenty serves), **every
app's data rows from the first apply** (buckets, secrets, database growth: $5.19) and the serving rows of the
apps named.

| What serves | Production, ceiling | Production, working month | With the load-balancer path (section 3a, unverified) |
| --- | --- | --- | --- |
| Nothing (the first apply) | 251 | 251 | 252 |
| GlitchTip | 373 | 373 | about 402 |
| GlitchTip + Chatwoot | 708 | 615 | about 737 / 644 |
| GlitchTip + Chatwoot + Twenty | **986** | **800** | **about 1,015 / 829** |

How they are worked: platform without Redis 246.00 + data rows 5.19 = 251.19; GlitchTip's serving rows (G1,
G2, G5) 121.91; Chatwoot brings Redis 56.76 and C1–C6 + C10 278.52 ceiling / 185.33 working; Twenty T1–T4 + T8
277.98 / 184.79. All three: 986.36 / 799.98. There is no staging line: staging uses these instances.
Memorystore (P4, U11) is still on the archived rate and **must be re-read live before the owner's cost yes**
(section 1, section 9).

The yes the owner gives per app:

| Yes for | Adds per month | Covers |
| --- | --- | --- |
| The first app (any) | platform without Redis and the data rows, about $251, plus the load-balancer path, about $29 (unverified) | sections 3 and 3a |
| GlitchTip | about $122 | section 4 |
| Chatwoot | about $188 (working month) to $281 (ceiling), plus Redis $57 if Twenty does not serve yet | section 5 |
| Twenty | about $187 (working month) to $280 (ceiling), plus Redis $57 if Chatwoot does not serve yet | section 6 |

## 8. Cost levers

1. **Sidecar CPU — production stays at 1 vCPU.** `cloud_sql_proxy_cpu` (no default) is `"1"` and
   `cloud_sql_proxy_memory` `"256Mi"` in `envs/production.tfvars`. A quarter vCPU would take about $158 off a
   working month (GlitchTip $42.57, Chatwoot web $31.28 and worker $26.59, Twenty the same), but with no
   staging to prove it first it is a later, separate pull request measured in production. Cloud Run's rules for
   a CPU limit below 1 ([Configure CPU limits for services][cpu]): at most 512 MiB of memory below 0.5 vCPU
   (1 GiB below 1 vCPU), steps of 0.01 from 0.08; the root's validation enforces both. Each container may take
   a fraction as long as the instance's sum is at least 1 vCPU ([Configure CPU limits for
   instances][cpu-instances]).
2. **Redis only when needed — DECIDED.** `google_redis_instance.ops` has `count = local.redis_needed ? 1 : 0`,
   where `redis_needed` is `serve.chatwoot || serve.twenty`: nothing serving, or GlitchTip alone, creates no
   Memorystore ($56.76 a month). Chatwoot and Twenty refuse to serve without it. TLS is unaffected: it is fixed
   when the instance is created, whenever that is. Deletion protection stays on: turning both apps off never
   deletes a running Redis.
3. **Committed use** once the sizes are proven: Cloud SQL 1 year saves 25 % of P1 (about $60), Cloud Run 1 year
   about 17 % (the "Cloud Run CUD - 1 Year" column on the same pricing page). Not decided.
   *Recommendation: not yet. After two to three months of production use, a 1-year Cloud SQL commitment on
   the size actually used (the single biggest line); no Cloud Run commitment until the working-month hours are
   measured.*

[cpu]: https://cloud.google.com/run/docs/configuring/services/cpu
[cpu-instances]: https://cloud.google.com/run/docs/configuring/instances/cpu

## 9. Before the production apply

The apply request (CI, `infra-gcp.yml`, job `approve-ops-production`) carries this page's rows re-read on the
day from the pricing pages above or the Cloud Billing Catalog API with the read-only plan identity, for:
Cloud Run instance-based, request-based (active and idle), jobs and worker pools; Cloud SQL Enterprise HA
vCPU, memory, SSD and backups; Memorystore Standard M1 (live page, not the archive); Cloud Storage Standard;
Secret Manager; Cloud Scheduler; and section 3a's estimates (global forwarding rule, load balancer data
processing, Cloud Armor policy, rules and requests, Certificate Manager), which are not yet verified. If an app's total moves by more than 10 % from section 7, the request says so
and waits for the owner's word again. The owner sets `FIGENTRA_OPS_APPLY` only after his yes
(`apps/academorix/help/src/internal/runbooks/gcp-infra.md` §13.3).
