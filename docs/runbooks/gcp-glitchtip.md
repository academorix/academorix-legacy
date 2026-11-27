# GlitchTip on Google Cloud (plan, ACA-2121)

Status: **built, not applied.** The code is `infra/gcp-ops/glitchtip/`, one of the three app modules of the ops
root `infra/gcp-ops/` (GlitchTip, Chatwoot, Twenty; one Terraform root, one state per environment).
CI plans it on pull requests and applies it from `main` once the owner has run the bootstrap (`docs/runbooks/gcp-infra.md` §13); production only after its approval and the owner's hold. Nothing is created yet. Today GlitchTip runs on AWS
(`infra/platform`, `docs/runbooks/glitchtip-errors.md`); this plan is its Google Cloud home. Production
lives in the ops tools' **own project, `academorix-ops`, in Doha (`me-central1`)**, apart from
`academorix-prod` and its children's data (no shared IAM, no shared network; CTO ruling 1, 27 Nov).
Staging lives in the ops tools' own staging project, **`academorix-ops-staging`**, also in Doha (fake data
only): the project is the IAM boundary in both environments (CTO ruling 27 Nov; `docs/runbooks/gcp-infra.md`
§13).

## 1. What a plan creates (per environment)

Shared by the ops apps (the root):

| Resource | Notes |
| --- | --- |
| VPC `academorix-ops`, subnet `academorix-ops-run` (10.30.0.0/24), private services range, service networking peering | Direct VPC egress for Cloud Run; private addresses for Cloud SQL and Memorystore. No NAT, no public IP |
| Cloud SQL `academorix-ops`, PostgreSQL 16, private address only, TLS required, IAM database sign-in on | one instance, a database and a user per app; production regional (two zones) `db-custom-2-7680`, staging zonal `db-custom-1-3840`; backups kept in the data region (14 kept), point-in-time recovery, deletion protection |
| Memorystore Redis `academorix-ops` | only while Chatwoot or Twenty serves (cost lever 2, CTO 27 Nov): GlitchTip alone creates none. Chatwoot (index 1) and Twenty (index 2) only; private services access, `noeviction`; production `STANDARD_HA`, staging `BASIC`. CTO ruling 3 (27 Nov): AUTH off (an AUTH string would land in Terraform state; the private network is the boundary); in-transit TLS on in production (`SERVER_AUTHENTICATION`, port 6378, apps on `rediss://` with the instance's CA), staging `DISABLED`. Details: `docs/runbooks/gcp-infra.md` §13.4 |
| Secret `ops-resend-smtp-key` | the Resend SMTP key, name only (Chatwoot and Twenty read it) |

GlitchTip's own (`infra/gcp-ops/glitchtip`, on the shared `app-base` and `cloud-run-service` modules):

| Resource | Notes |
| --- | --- |
| Database `glitchtip` and IAM user `academorix-glitchtip@<project>.iam` | no password: the runtime account signs in through the Cloud SQL Auth Proxy sidecar (`--auto-iam-authn`, private IP) |
| Bucket `<project>-glitchtip-attachments` | private (public access prevention enforced), versioned, in the data region; objects deleted after 90 days |
| Secret `glitchtip-secret-key` | Secret Manager, **name only**, replicated in the data region only, read by the runtime account only; the value is set in Infisical by the owner |
| Cloud Run `academorix-glitchtip` (only when `serve = { glitchtip = true }`) | the image pinned by digest from this project's `academorix-glitchtip` registry (`infra/gcp-ops/images.json`), web and worker in one process (`SERVER_ROLE=all_in_one`), exactly one instance, CPU always allocated, 1 vCPU / 1 GiB plus the proxy sidecar, registration and organization creation off |
| `roles/run.invoker` for `allUsers` | only when `public_ingestion = true` (section 2) |

Variable validation ties project and region to the environment (`academorix-ops-staging` / `me-central1`,
`academorix-ops` / `me-central1`). The runtime account is `academorix-glitchtip@<project>`, created by
the bootstrap. The state bucket is `academorix-ops-staging-tfstate` (staging) and `academorix-ops-tfstate`
(production), prefix `gcp-ops`.

No secret value and no password is in Terraform or its state: there is no secret version, no generated
password, and the database sign-in is IAM. The state bucket still stays private and versioned, and only
the CI deploy and plan identities of that project and the owner may read it. Rotating the secret key is
a new value in Infisical and a new revision (the service reads `latest`).
`infra/gcp-ops/.terraform.lock.hcl` is committed (linux and macOS, amd64 and arm64) so the provider
versions are the ones validated here; update it only in a pull request.

## 2. Access (CTO ruling 1, 27 Nov): public ingestion, the web UI behind Cloudflare Access

**Decided.** `public_ingestion = true` in both `envs/*.tfvars`: the field apps (browsers and phones, with no
Google identity) must post errors. `infra/gcp-modules/cloud-run-service` never takes `allUsers` in its
invoker list; public calls are its separate `public_invoker` switch, which GlitchTip sets from
`public_ingestion` (no default in `variables.tf`, so a tfvars without it does not plan).

**The web UI goes behind Cloudflare Access; the ingest paths stay outside it.** The repository does not
manage Cloudflare Access in code (no `cloudflare_zero_trust_access_application` anywhere; the Ops hosts'
Access is an owner step too, `docs/runbooks/ops-access.md`), so this is an owner step in the Zero Trust
dashboard, done before the first DSN points at `errors.academorix.com` (staging: the same on
`errors-staging.academorix.com`). Access picks the application with the most specific matching path, so
the UI application covers the whole host and one **Bypass** application covers the ingest paths. Idris creates
both (and the staging twins) through the Cloudflare API with the exact bodies in
`docs/runbooks/gcp-ops-cloudflare-access.md` (section 3: two shared policies, then the applications; DNS in
section 5); the steps below are the same in the dashboard.

1. Zero Trust → Access → Applications → Add an application → Self-hosted, name `GlitchTip (web UI)`,
   domain `errors.academorix.com` (no path: the whole host). Policy `GlitchTip staff`, action **Allow**,
   include *Emails ending in* `@figentra.com` and `@academorix.com` (the same identity provider as the Ops
   hosts, `ops-access.md` step 1). Session duration 24 hours. No service token.
2. Add an application → Self-hosted, name `GlitchTip (SDK ingest)`, with one public hostname per path below,
   policy `SDK ingest`, action **Bypass**, include *Everyone*. These are every path GlitchTip 6.2.6 takes
   events on (`glitchtip/urls.py`, `apps/event_ingest/api.py`, `apps/event_ingest/embed_api.py`), all
   authenticated by the project key in the DSN, never by a person:

   | Path | What posts there |
   | --- | --- |
   | `errors.academorix.com/api/*/store/` | legacy Sentry SDKs (`event_ingest` router `/{project_id}/store/`) |
   | `errors.academorix.com/api/*/envelope/` | current Sentry SDKs: errors, sessions, attachments |
   | `errors.academorix.com/api/*/security/` | CSP and other browser security reports |
   | `errors.academorix.com/api/*/minidump/` | native crash minidumps |
   | `errors.academorix.com/api/embed/error-page/` | the browser SDK's user feedback dialog (GET and POST) |
   | `errors.academorix.com/v1/logs` | OTLP/HTTP log export (`otlp_logs_view`) |
   | `errors.academorix.com/_health/` | the health check an outside uptime monitor may call |

   Not bypassed: `/api/0/` (the REST API, including release and source-map uploads), `/admin/`,
   `/accounts/`, `/_allauth/`, `/oauth/` and the web app. A source-map upload from CI (`sentry-cli`,
   `SENTRY_AUTH_TOKEN`, `apps/mobile/app.config.ts`) therefore needs an Access service token sent as the
   `CF-Access-Client-Id` / `CF-Access-Client-Secret` headers, added to the UI application's policy as a
   **Service Auth** rule; the owner makes it when the first upload is wired (none is wired today).
3. Check: an anonymous `curl -s -o /dev/null -w '%{http_code}' https://errors.academorix.com/api/0/` answers
   302 to the Access sign-in, `https://errors.academorix.com/_health/` answers 200, and one test event from
   the console's SDK arrives (section 4).

**The `run.app` address.** The `allUsers` grant makes the whole service public on its generated `*.run.app`
address too (ingress `INGRESS_TRAFFIC_ALL`), and that address does not pass through Cloudflare, so Access and
the edge rate limits do not cover it. Until the domain step closes it (`default_uri_disabled = true` with a
Cloud Run domain mapping or a load balancer in front, or ingress `INTERNAL_AND_CLOUD_LOAD_BALANCING`; Cloud
Run domain mappings are not offered in every region, so check `me-central1` first), GlitchTip's own sign-in
(registration and organization creation off) is the UI's gate on that address. That is an open item for the
CTO (section 3, question 9), not something this step can close.

Also kept: Cloudflare rate limiting on the ingest paths (as for the AWS stack), and the DPA note as in ADR
0008: no user, IP, screenshots or replay are sent by the SDKs.

## 3. Open questions (each needs an answer before an apply)

1. Does GlitchTip 6.2.6 run with no Valkey? The AWS stack gives it one (`VALKEY_URL`). This plan
   leaves it out (it is optional in the current GlitchTip docs, to be verified on staging); if it is
   needed, GlitchTip gets its own database index on the shared Memorystore (`local.redis_db` in
   `infra/gcp-ops/main.tf`), a one-line change.
2. Attachments use `GS_BUCKET_NAME` (GlitchTip's Google Cloud Storage setting). Verify the variable
   name against the 6.2.6 image's settings on staging; the fallback is the S3-compatible HMAC keys.
3. Email: no SMTP is configured (GlitchTip then prints mails to its log). Alerts by email need an
   `EMAIL_URL` and a sender decision; the shared `ops-resend-smtp-key` secret is there to reuse.
4. Instance count: one instance is a single point of failure (a restart means a short gap, the SDKs
   retry). Two instances need the worker split from the web role first. A revision rollout also
   starts the new revision before the old one drains, so for a moment two all-in-one processes (two
   sets of periodic jobs) run: harmless for error tracking at this size.
5. First start: migrations must fit the startup probe (24 checks 10 s apart = 240 s, Cloud Run's
   ceiling); confirm on staging, and whether GlitchTip also needs `GS_PROJECT_ID`.
6. Alerting: no Monitoring alert exists on the service or the database, and no `EMAIL_URL`; both are
   needed before production use.
7. Decided (CTO ruling 4, 27 Nov): `cloudsqlsuperuser` on staging only. In production the IAM user gets no
   role from Terraform, and before GlitchTip serves the owner runs the SQL step in
   `docs/runbooks/gcp-infra.md` §13.6 (`glitchtip` owned by `academorix-glitchtip@academorix-ops.iam`,
   `pg_trgm` made by `postgres`); the root refuses `serve.glitchtip` in production until
   `db_ownership_done = true`.
8. Decided (cost lever 1, CTO 27 Nov): the proxy sidecar takes `cloud_sql_proxy_cpu` / `cloud_sql_proxy_memory`
   from the tfvars, 0.25 vCPU / 256 MiB on staging and 1 vCPU / 256 MiB in production. The first staging serve
   proves Cloud Run accepts a quarter vCPU beside the 1 vCPU app (`docs/runbooks/gcp-ops-cost.md` section 8);
   production follows in a later pull request.
9. The `*.run.app` address bypasses Cloudflare Access (section 2). Closing it needs the domain step
   (domain mapping or load balancer, then `default_uri_disabled`); until then the UI on that address is
   gated by GlitchTip's own sign-in only. CTO: accept that window, or make the domain step come first.

## 4. What the apply needs first (none of it exists yet)

- The owner's bootstrap (`infra/gcp-bootstrap.sh --root gcp-ops`) creates the project `academorix-ops`
  (owner step), the runtime accounts `academorix-{glitchtip,chatwoot,twenty}@<project>` with
  `roles/cloudsql.client` and `roles/cloudsql.instanceUser`, the Artifact Registry repositories named
  in `infra/gcp-ops/images.json`, the `academorix-ops-tfstate` bucket and the deploy identity's
  roles for Cloud SQL, Memorystore, Compute networking, Secret Manager, the buckets and Cloud Run.
  In production those roles are granted in `academorix-ops` only, never in `academorix-prod`.
- The digest-pinned copies of the images in `infra/gcp-ops/images.json` (GlitchTip 6.2.6 and the
  Cloud SQL Auth Proxy) pushed by CI, unchanged, into the environment's registry.
- The value of `glitchtip-secret-key` set in Infisical by the owner (synced to Secret Manager), and
  then `serve = { glitchtip = true }` in the environment's tfvars, after the owner's cost yes.
- The workflow exists (`infra-gcp.yml`, root `gcp-ops`; `gcp-infra.md` §13.2): plan on pull requests
  with the read-only identity, apply on main, production after `approve-ops-production` and only while
  the owner's `GCP_OPS_PRODUCTION_APPLY_OK` is `true`.
- The Head of Engineering and CTO sequence: staging first, one error from the console, then production.

## 5. Moving from AWS (after the apply, not part of this plan)

New project DSNs on the GCP instance (the AWS ones stay valid until the swap), a custom domain
pointed at the Cloud Run address, the DSN swap from `docs/runbooks/glitchtip-errors.md` steps 4 to 6,
then the AWS GlitchTip service is stopped and its data kept for the retention window. Events are not
migrated: errors are short-lived and the 90-day window refills on its own.

## 6. Cost

`docs/runbooks/gcp-ops-cost.md` sections 4 and 7, from the GCP pricing pages read 27 Nov 2026, with the cost
levers decided by the CTO on 27 Nov: GlitchTip itself is about **$122 a month in production** (its always-on
1 vCPU / 1 GiB instance and the 1 vCPU proxy sidecar, nearly half of it). The shared platform it is the first
user of (section 3 there: the HA Cloud SQL instance and the Resend key; no Memorystore, which only Chatwoot
and Twenty bring) is about $246 in production, so a GlitchTip-only production month is about $373 with every
app's data rows. Staging serves it only while it is checked: about $0.09 an hour (0.25 vCPU sidecar), about
$2.30 for the 20 check hours a month the cost page assumes; left on a whole month it would be about $66. The
apply request re-reads the prices on the day (section 9 there).

**On staging (cost lever 3, CTO 27 Nov):** `serve` is `{}` by default, so GlitchTip runs on staging only while
it is checked. To check it: set `serve = { glitchtip = true }` in `infra/gcp-ops/envs/staging.tfvars` in a
pull request, merge it (`GCP_OPS_APPLY` on, so `apply-ops-staging` applies), run the checks, then set
`serve = {}` again and merge so the apply removes the running services. The database, bucket and secret names stay
(`docs/runbooks/gcp-infra.md` §13.7).
