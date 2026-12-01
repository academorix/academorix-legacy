# Figentra Errors: GlitchTip on Google Cloud (plan, ACA-2121)

**Figentra Errors** is GlitchTip run as a Figentra company-wide service (owner decision 27 Nov) at
`https://errors.figentra.com`, in the project `figentra-ops`. Inside it, Academorix has its own organization
(`academorix`) with **one project per Academorix app and environment** (`console-staging`,
`console-production`, `mobile-staging`, `mobile-production`, `web-staging`, `web-production`, and so on): staging
builds take the staging project's DSN, production builds the production project's
(`apps/academorix/docs/src/internal/runbooks/glitchtip-errors.md`). The owner creates the organization and projects in the UI after the
first serve; DSNs are public configuration, never secrets.

Status: **built, not applied.** The code is `infra/figentra-ops/glitchtip/`, one of the three app modules of the ops
root `infra/figentra-ops/` (GlitchTip, Chatwoot, Twenty; one Terraform root, production only: no staging ops infra).
CI plans it on pull requests and applies it from `main` once the owner has run the bootstrap (`apps/academorix/docs/src/internal/runbooks/gcp-infra.md` §13); production only after its approval, while the owner's apply switch `FIGENTRA_OPS_APPLY` is on. Nothing is created yet. Today GlitchTip runs on AWS
(`infra/platform`, `apps/academorix/docs/src/internal/runbooks/glitchtip-errors.md`); this plan is its Google Cloud home. Production
lives in the ops tools' **own project, `figentra-ops`, in Doha (`me-central1`)**, apart from
`academorix-prod` and its children's data (no shared IAM, no shared network; CTO ruling 1, 27 Nov).
There is **no staging GlitchTip** (owner decision 27 Nov: the ops tools run in production only). One instance
serves every environment: each Academorix app has a `staging` and a `production` project in it, and staging
builds send to the staging project's DSN (section 2). The project is the IAM boundary (CTO ruling 27 Nov;
`apps/academorix/docs/src/internal/runbooks/gcp-infra.md` §13).

## 1. What a plan creates (production only)

Shared by the ops apps (the root):

| Resource | Notes |
| --- | --- |
| VPC `figentra-ops`, subnet `figentra-ops-run` (10.30.0.0/24), private services range, service networking peering | Direct VPC egress for Cloud Run; private addresses for Cloud SQL and Memorystore. No NAT, no public IP |
| Cloud SQL `figentra-ops`, PostgreSQL 16, private address only, TLS required, IAM database sign-in on | one instance, a database and a user per app; regional (two zones) `db-custom-2-7680`; backups kept in the data region (14 kept), point-in-time recovery, deletion protection |
| Memorystore Redis `figentra-ops` | only while Chatwoot or Twenty serves (cost lever 2, CTO 27 Nov): GlitchTip alone creates none. Chatwoot (index 1) and Twenty (index 2) only; private services access, `noeviction`; `STANDARD_HA`. CTO ruling 3 (27 Nov): AUTH off (an AUTH string would land in Terraform state; the private network is the boundary); in-transit TLS on (`SERVER_AUTHENTICATION`, port 6378, apps on `rediss://` with the instance's CA). Details: `apps/academorix/docs/src/internal/runbooks/gcp-infra.md` §13.5 |
| Secret `ops-resend-smtp-key` | the Resend SMTP key, name only (Chatwoot and Twenty read it) |

GlitchTip's own (`infra/figentra-ops/glitchtip`, on the shared `app-base` and `cloud-run-service` modules):

| Resource | Notes |
| --- | --- |
| Database `glitchtip` and IAM user `figentra-glitchtip@<project>.iam` | no password: the runtime account signs in through the Cloud SQL Auth Proxy sidecar (`--auto-iam-authn`, private IP) |
| Bucket `<project>-glitchtip-attachments` | private (public access prevention enforced), versioned, in the data region; objects deleted after 90 days |
| Secret `glitchtip-secret-key` | Secret Manager, **name only**, replicated in the data region only, read by the runtime account only; the value is set in Infisical by the owner |
| Cloud Run `figentra-glitchtip` (only when `serve = { glitchtip = true }`) | the image pinned by digest from this project's `figentra-glitchtip` registry (`infra/figentra-ops/images.json`), web and worker in one process (`SERVER_ROLE=all_in_one`), exactly one instance, CPU always allocated, 1 vCPU / 1 GiB plus the proxy sidecar, registration and organization creation off |
| `roles/run.invoker` for `allUsers` | only when `public_ingestion = true` (section 2) |

Variable validation accepts `environment = "production"`, `figentra-ops` and `me-central1` only. The runtime
account is `figentra-glitchtip@<project>`, created by the bootstrap. The state bucket is
`figentra-ops-tfstate`, prefix `figentra-ops`.

No secret value and no password is in Terraform or its state: there is no secret version, no generated
password, and the database sign-in is IAM. The state bucket still stays private and versioned, and only
the CI deploy and plan identities of that project and the owner may read it. Rotating the secret key is
a new value in Infisical and a new revision (the service reads `latest`).
`infra/figentra-ops/.terraform.lock.hcl` is committed (linux and macOS, amd64 and arm64) so the provider
versions are the ones validated here; update it only in a pull request.

## 2. Access (CTO ruling 1, 27 Nov): public ingestion, the web UI behind Cloudflare Access

**Decided.** `public_ingestion = true` in `envs/production.tfvars`: the field apps (browsers and phones, with no
Google identity) must post errors. `infra/gcp-modules/cloud-run-service` never takes `allUsers` in its
invoker list; public calls are its separate `public_invoker` switch, which GlitchTip sets from
`public_ingestion` (no default in `variables.tf`, so a tfvars without it does not plan).

**The web UI goes behind Cloudflare Access; the ingest paths stay outside it.** The applications are
declared as code in `infra/cloudflare/access` (ACA-2952 f5, scope `figentra`, `errors` and `errors-ingest`, both
`off`) and are made by hand until the CTO adopts them there (the Ops hosts' Access likewise,
`apps/academorix/docs/src/internal/runbooks/ops-access.md`), so today this is an owner step in the Zero Trust dashboard, done before the first DSN points at `errors.figentra.com` (there is no staging host: staging
apps use this host with their staging project's DSN). Access picks the application with the most specific matching path, so
the UI application covers the whole host and one **Bypass** application covers the ingest paths. Idris creates
both through the Cloudflare API with the exact bodies in
`apps/academorix/docs/src/internal/runbooks/figentra-ops-cloudflare-access.md` (section 3: two shared policies, then the applications; DNS in
section 5); the steps below are the same in the dashboard.

1. Zero Trust → Access → Applications → Add an application → Self-hosted, name `Figentra Errors (web UI)`,
   domain `errors.figentra.com` (no path: the whole host). Policy `GlitchTip staff`, action **Allow**,
   include *Emails ending in* `@figentra.com` and `@academorix.com` (the same identity provider as the Ops
   hosts, `ops-access.md` step 1). Session duration 24 hours. No service token.
2. Add an application → Self-hosted, name `Figentra Errors (SDK ingest)`, with one public hostname per path below,
   policy `SDK ingest`, action **Bypass**, include *Everyone*. These are every path GlitchTip 6.2.6 takes
   events on (`glitchtip/urls.py`, `apps/event_ingest/api.py`, `apps/event_ingest/embed_api.py`), all
   authenticated by the project key in the DSN, never by a person:

   | Path | What posts there |
   | --- | --- |
   | `errors.figentra.com/api/*/store/` | legacy Sentry SDKs (`event_ingest` router `/{project_id}/store/`) |
   | `errors.figentra.com/api/*/envelope/` | current Sentry SDKs: errors, sessions, attachments |
   | `errors.figentra.com/api/*/security/` | CSP and other browser security reports |
   | `errors.figentra.com/api/*/minidump/` | native crash minidumps |
   | `errors.figentra.com/api/embed/error-page/` | the browser SDK's user feedback dialog (GET and POST) |
   | `errors.figentra.com/v1/logs` | OTLP/HTTP log export (`otlp_logs_view`) |
   | `errors.figentra.com/_health/` | the health check an outside uptime monitor may call |

   Not bypassed: `/api/0/` (the REST API, including release and source-map uploads), `/admin/`,
   `/accounts/`, `/_allauth/`, `/oauth/` and the web app. A source-map upload from CI (`sentry-cli`,
   `SENTRY_AUTH_TOKEN`, `apps/academorix/mobile/app.config.ts`) therefore needs an Access service token sent as the
   `CF-Access-Client-Id` / `CF-Access-Client-Secret` headers, added to the UI application's policy as a
   **Service Auth** rule; the owner makes it when the first upload is wired (none is wired today).
3. Check: an anonymous `curl -s -o /dev/null -w '%{http_code}' https://errors.figentra.com/api/0/` answers
   302 to the Access sign-in, `https://errors.figentra.com/_health/` answers 200, and one test event from
   the console's SDK arrives (section 4).

**The `run.app` address is closed** (CTO, 27 Nov). The service's ingress is
`INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER`: the only way in is `errors.figentra.com` through Cloudflare and the
external HTTPS load balancer, whose Cloud Armor policy admits Cloudflare's ranges only
(`infra/figentra-ops/lb.tf`, `figentra-ops-cloudflare-access.md` §5). The `allUsers` invoker grant stays: the
load balancer forwards requests without a Google identity, and Access plus GlitchTip's own sign-in are the
gates.

Also kept: Cloudflare rate limiting on the ingest paths (as for the AWS stack), and the DPA note as in ADR
0008: no user, IP, screenshots or replay are sent by the SDKs.

## 3. Open questions (each needs an answer before an apply)

1. Does GlitchTip 6.2.6 run with no Valkey? The AWS stack gives it one (`VALKEY_URL`). This plan
   leaves it out (it is optional in the current GlitchTip docs, to be verified on the first serve); if it is
   needed, GlitchTip gets its own database index on the shared Memorystore (`local.redis_db` in
   `infra/figentra-ops/main.tf`), a one-line change.
2. Attachments use `GS_BUCKET_NAME` (GlitchTip's Google Cloud Storage setting). Verify the variable
   name against the 6.2.6 image's settings on the first serve; the fallback is the S3-compatible HMAC keys.
3. Email: no SMTP is configured (GlitchTip then prints mails to its log). Alerts by email need an
   `EMAIL_URL` and a sender decision; the shared `ops-resend-smtp-key` secret is there to reuse.
4. Instance count: one instance is a single point of failure (a restart means a short gap, the SDKs
   retry). Two instances need the worker split from the web role first. A revision rollout also
   starts the new revision before the old one drains, so for a moment two all-in-one processes (two
   sets of periodic jobs) run: harmless for error tracking at this size.
5. First start: migrations must fit the startup probe (24 checks 10 s apart = 240 s, Cloud Run's
   ceiling); confirm on the first serve, and whether GlitchTip also needs `GS_PROJECT_ID`.
6. Alerting: no Monitoring alert exists on the service or the database, and no `EMAIL_URL`; both are
   needed before production use.
7. Decided (CTO ruling 4, 27 Nov): no `cloudsqlsuperuser` for any app user. The IAM user gets no
   role from Terraform, and before GlitchTip serves the owner runs the SQL step in
   `apps/academorix/docs/src/internal/runbooks/gcp-infra.md` §13.6 (`glitchtip` owned by `figentra-glitchtip@figentra-ops.iam`,
   `pg_trgm` made by `postgres`); the root refuses `serve.glitchtip` in production until
   `db_ownership_done = true`.
8. Decided (cost lever 1): the proxy sidecar takes `cloud_sql_proxy_cpu` / `cloud_sql_proxy_memory` from the
   tfvars, 1 vCPU / 256 MiB; a quarter vCPU would be a later pull request (`apps/academorix/docs/src/internal/runbooks/figentra-ops-cost.md`
   section 8).
9. Decided (CTO, 27 Nov): the load-balancer path. Ingress LB-only (`*.run.app` closed), a serverless NEG
   behind a global external HTTPS load balancer, Cloud Armor allowing Cloudflare's ranges only, a
   Google-managed certificate for `errors.figentra.com` (`infra/figentra-ops/lb.tf`).

## 4. What the apply needs first (none of it exists yet)

- The owner's bootstrap (`infra/gcp-bootstrap.sh --root figentra-ops`) creates the project `figentra-ops`
  (owner step), the runtime accounts `figentra-{glitchtip,chatwoot,twenty}@<project>` with
  `roles/cloudsql.client` and `roles/cloudsql.instanceUser`, the Artifact Registry repositories named
  in `infra/figentra-ops/images.json`, the `figentra-ops-tfstate` bucket and the deploy identity's
  roles for Cloud SQL, Memorystore, Compute networking, Secret Manager, the buckets and Cloud Run.
  In production those roles are granted in `figentra-ops` only, never in `academorix-prod`.
- The digest-pinned copies of the images in `infra/figentra-ops/images.json` (GlitchTip 6.2.6 and the
  Cloud SQL Auth Proxy) pushed by CI, unchanged, into the environment's registry.
- The value of `glitchtip-secret-key` set in Infisical by the owner (synced to Secret Manager), and
  then `serve = { glitchtip = true }` in the environment's tfvars, after the owner's cost yes.
- The workflow exists (`infra-gcp.yml`, root `figentra-ops`; `gcp-infra.md` §13.2): plan on pull requests
  with the read-only identity, apply on main after `approve-ops-production` and only while the owner's
  `FIGENTRA_OPS_APPLY` is `true`.
- The Head of Engineering and CTO sequence: one error from a staging build into the staging project, then
  one from production into the production project.

## 5. Moving from AWS (after the apply, not part of this plan)

New project DSNs on the GCP instance (the AWS ones stay valid until the swap), a custom domain
pointed at the Cloud Run address, the DSN swap from `apps/academorix/docs/src/internal/runbooks/glitchtip-errors.md` steps 4 to 6,
then the AWS GlitchTip service is stopped and its data kept for the retention window. Events are not
migrated: errors are short-lived and the 90-day window refills on its own.

## 6. Cost

`apps/academorix/docs/src/internal/runbooks/figentra-ops-cost.md` sections 4 and 7, from the GCP pricing pages read 27 Nov 2026, production
only: GlitchTip itself is about **$122 a month in production** (its always-on
1 vCPU / 1 GiB instance and the 1 vCPU proxy sidecar, nearly half of it). The shared platform it is the first
user of (section 3 there: the HA Cloud SQL instance and the Resend key; no Memorystore, which only Chatwoot
and Twenty bring) is about $246 in production, so a GlitchTip-only production month is about $373 with every
app's data rows. There is no staging line: staging builds use the same instance (their own project in it).
The apply request re-reads the prices on the day (section 9 there).
