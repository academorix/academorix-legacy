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
| Memorystore Redis `academorix-ops` | Chatwoot (index 1) and Twenty (index 2) only; private services access, `noeviction`; production `STANDARD_HA`, staging `BASIC` |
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

## 2. Decision for the CTO: public ingestion

Browsers and phones send events to the DSN host with no Google identity, so the service must accept
unauthenticated calls. `infra/gcp-modules/cloud-run-service` never takes `allUsers` in its invoker
list; public calls are its separate `public_invoker` switch, which GlitchTip sets from the variable
`public_ingestion`, which has no default and is not set in the committed tfvars. Recommendation:

- yes, public ingestion, because there is no alternative for a browser SDK; the paths that matter are
  the ingest endpoints (`/api/<project>/envelope/`), protected by the project key in the DSN, while
  sign-in is the application's own (registration is off);
- Cloudflare in front of the custom domain (as for the AWS stack): rate limiting on the ingest
  paths and Access on the admin paths (`/admin`, `/api/0/`). Cloud Run custom domains are not offered
  in every region: check `me-central1` before the domain step, otherwise a Cloud Run behind an
  external load balancer is the alternative and costs more;
- the grant makes the **whole service** public on its generated `*.run.app` address (ingress is
  `INGRESS_TRAFFIC_ALL`; with `public_ingestion = false` nobody can call it, because no one holds the
  invoker role). Cloudflare Access and the rate limits on the custom domain are therefore bypassed by
  anyone who calls the `run.app` address directly. Until the domain step closes that address
  (`default_uri_disabled = true` on the service with the load balancer or the Cloud Run domain
  mapping in front, or ingress `INTERNAL_AND_CLOUD_LOAD_BALANCING`), the application's own sign-in
  (registration off) and the project keys in the DSNs are the only gate. The CTO's yes covers that
  window, or the domain step comes before the first public DSN;
- the DPA note stays as in ADR 0008: no user, IP, screenshots or replay are sent by the SDKs.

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
7. The IAM database user holds `cloudsqlsuperuser` (what Cloud SQL gives every password user it
   creates), because PostgreSQL 16 grants nothing on `public` to other users. Narrowing it to the
   owner of its own database only is a follow-up SQL step on the shared instance.
8. The proxy sidecar takes 1 vCPU / 256 MiB next to the app; confirm on staging whether a smaller CPU
   limit is accepted for a sidecar (it changes the cost line, not the design).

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

`docs/runbooks/gcp-ops-cost.md` section 4, from the GCP pricing pages read 27 Nov 2026: GlitchTip itself is
about **$122 a month in production** (its always-on 1 vCPU / 1 GiB instance and the 1 vCPU proxy sidecar,
nearly half of it) and the same, about $122, in staging (also Doha). The shared platform it is the first user
of (section 3 there: the HA Cloud SQL instance, Memorystore, the Resend key) is about $303 in production and
$107 in staging, so a GlitchTip-only production month is about $425. The apply request re-reads the prices on the day (section 9
there).
