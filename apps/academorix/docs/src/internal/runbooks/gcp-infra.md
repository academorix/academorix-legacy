# Google Cloud infrastructure (Terraform) — runbook

ACA-2103 piece 2. Everything Academorix runs on Google Cloud outside Encore is Terraform, applied by
CI only (`.github/workflows/infra-gcp.yml`). Nobody applies by hand. The owner's only manual steps are
the one-time bootstrap per project (§3) and the production approval per release; for the ops root
(figentra-ops, production only) also the apply switch `FIGENTRA_OPS_APPLY`, set right after the cost yes (§13.2, §13.3).

The first resource is **academorix-scan**: ClamAV (clamd) on Cloud Run that scans uploads in the
environment's own care-files bucket, in the same project and region (piece 1, the backend provider,
is `services/platform/files/src/modules/files/services/scan-gcp.service.ts`).

## 1. Layout

```
infra/
  gcp-bootstrap.sh              owner, once per project and root (§3 gcp-app, §13 --root figentra-ops); --dry-run prints only
  gcp-modules/                  modules shared by every GCP root (gcp-app, figentra-ops)
    cloud-run-service/          Cloud Run v2 service, IAM required, authoritative run.invoker
    cloud-run-worker-pool/      Cloud Run v2 worker pool (background workers: Sidekiq, Twenty's worker)
  figentra-ops/                      root: the ops tools GlitchTip, Chatwoot, Twenty (§13; their own project, production only)
  gcp-app/                      root: resources in the app projects
    versions.tf                 Terraform 1.17.1 (mise.toml), google provider ~> 8.10.0 (.terraform.lock.hcl)
    envs/staging.tfvars         academorix-staging, europe-west1
    envs/staging.gcs.tfbackend  state: gs://academorix-staging-tfstate/gcp-app (versioned, own project)
    envs/production.tfvars      academorix-prod, me-central1
    envs/production.gcs.tfbackend  state: gs://academorix-prod-tfstate/gcp-app
    scripts/ci.sh               the workflow's shell (ready, image, init, plan, apply, push-image)
    scan/                       module: the scanner (bucket read grant + Cloud Run service)
      image/                    the container: Dockerfile, clamd.conf, freshclam.conf, server.mjs, tests
```

One state per environment, each in a versioned bucket in that environment's own project. No
workspaces. Variable validation refuses a project or region that doesn't belong to the environment
(staging = `academorix-staging` / `europe-west1`; production = `academorix-prod` / `me-central1`), and
an image from any other project's registry.

## 2. The scanner

| Rule | How |
| --- | --- |
| Same project and region as the files | One service per environment, region fixed by variable validation; image only from that project's `academorix-scan` registry |
| No file bytes through the backend | The backend POSTs `{ objectKey, generation? }`; the scanner's own account `academorix-scan@` reads the object (`roles/storage.objectViewer` on the care-files bucket only) and streams it to clamd INSTREAM. It writes nowhere |
| Auth | Ingress `all`, IAM required, `roles/run.invoker` for Encore's service account only (authoritative). Internal ingress would refuse Encore: its Cloud Run service uses Direct VPC egress `private-ranges-only`, so its calls to `*.run.app` don't enter through the VPC |
| Answers | `200 {"result":"clean"\|"infected"\|"unscannable"}`; `400` anything but exactly `{objectKey, generation?}`; `404` no such object / generation; `503` signatures older than 24 h or clamd not up; `500` clamd error (no verdict; the backend asks again) |
| Limits | Objects over 200 MB (the upload cap) are `unscannable` from the metadata alone, never read. clamd: MaxFileSize / StreamMaxLength 201M, MaxScanSize 400M (archive bombs), MaxRecursion 16, MaxFiles 10000, MaxScanTime 60 s, AlertExceedsMax / AlertEncrypted / AlertBroken* on. A limit, encrypted or broken file is `unscannable` (quarantine), never `clean` |
| Size | production: min 1 instance, 1 vCPU / 3 GiB, max 3, CPU always allocated (freshclam between requests); staging: min 0, max 1; 2 scans per instance |
| Outbound calls | GCS and the ClamAV mirrors (`database.clamav.net`) only. No telemetry |

Image: `clamav/clamav:1.5.5` pinned by digest (Alpine 3.24, signatures bundled), plus the `node`
binary from `node:24.22.0-alpine3.24` pinned by digest. Node built-ins only, no npm packages. Tags in
the registry are `src-<hash of infra/gcp-app/scan/image>` and immutable, so a plan shows an image
change only when the image source changed. Cloud Run pulls only from the project's own registry.

## 3. Bootstrap (owner, once per project, about 15 minutes)

> **Step 0, before any bootstrap.** Confirm the real values Encore created: the project ids
> (`academorix-staging`, `academorix-prod`) and Encore's Cloud Run service account per environment
> (`gcloud run services describe <encore service> --project <id> --region <region>
> --format='value(spec.template.spec.serviceAccountName)'`). If any differs from the defaults in
> `envs/*.tfvars` and the bootstrap's `--env` table, fix those first (a one-line PR) and stop.
>
> **HARD STOP: do not bootstrap production until staging has applied AND the EICAR check (§7)
> passed.** The first staging apply is the proof for the Google details this design relies on and
> that are not confirmed from the documentation: that the first apply adopts the placeholder service
> (the import block) with only the service-level grants and `run.operations.get`, and that `has()` and
> the ternary are accepted in the Workload Identity attribute mapping. If either fails on staging, fix
> it on staging before production is touched. (No grant depends on a Cloud Run IAM condition any more:
> CTO ruling 27 Nov, "IAM condition grammar" below.)


Prerequisites: `gcloud` signed in as an owner of the project. Read the printed commands first:

```bash
infra/gcp-bootstrap.sh --env staging --dry-run
infra/gcp-bootstrap.sh --env production --dry-run
```

Then, for each project (staging first):

```bash
infra/gcp-bootstrap.sh --env staging    --care-files-bucket <staging care-files bucket>
infra/gcp-bootstrap.sh --env production --care-files-bucket <production care-files bucket>
```

(If the bucket name isn't known yet, run without `--care-files-bucket`, then again with it; the script
is idempotent.) It makes, in that project:

1. APIs: run, artifactregistry, iam, iamcredentials, sts, storage, cloudresourcemanager.
2. `gs://<project>-tfstate` in the project's region: versioned, uniform access, public access prevented.
3. Workload Identity pool `github`, provider `academorix-legacy` (GitHub OIDC):
   - attribute condition: `assertion.repository == "academorix/academorix-legacy" && assertion.repository_owner == "academorix"`;
   - `attribute.gate` = `apply-<environment>` only when `ref == refs/heads/main`, `job_workflow_ref ==
     academorix/academorix-legacy/.github/workflows/infra-gcp.yml@refs/heads/main` and the job runs in a
     GitHub Environment; otherwise `plan`.
4. `tf-deploy@` impersonable only by `attribute.gate/apply-staging` (staging project) or
   `apply-production` (production project); `tf-plan@` by any job of the repository (read-only).
5. The scanner account `academorix-scan@` (no project roles), the Artifact Registry repository
   `academorix-scan` (docker, immutable tags, keep the 10 newest, delete older than 30 days), **the
   `academorix-scan` Cloud Run service itself** (once; skipped when it exists), and:

| Identity | Grant | Scope |
| --- | --- | --- |
| tf-deploy | `roles/run.admin` | the `academorix-scan` **service** only: a resource-level binding (`gcloud run services add-iam-policy-binding`), no IAM condition. `run.admin` rather than `run.developer` because Terraform also sets the service's `run.invoker` IAM (`run.services.setIamPolicy`, which `run.developer` lacks) |
| tf-deploy | custom `academorixRunOperations` (`run.operations.get` only) | project: an update returns a long-running operation (`projects/<p>/locations/<r>/operations/<id>`) that has no service-level IAM. Read-only; it reads no service and changes nothing |
| tf-deploy | `roles/iam.serviceAccountUser` | `academorix-scan@` only (act as the scanner's runtime account) |
| tf-deploy | `roles/artifactregistry.writer` | the `academorix-scan` repository only |
| tf-deploy | custom `academorixBucketIamAdmin` (get / get+set IAM policy) | the care-files bucket only |
| tf-deploy | `roles/storage.objectAdmin` | the state bucket only |
| tf-deploy | custom `academorixServiceEnable` (`serviceusage.services.enable`, `.get`, `.list`, `serviceusage.operations.get`) | project: Terraform turns on the APIs the services call (`infra/gcp-app/vision-api.tf`: Cloud Vision for the community photo check, ACA-987). Service Usage takes no per-API condition, so this is the narrowest grant; it has no `disable` |
| tf-plan | `roles/run.viewer` on the `academorix-scan` service (resource-level), `roles/iam.serviceAccountViewer` on `academorix-scan@`, custom `academorixBucketIamView` on the care-files bucket, custom `academorixServiceView` (`serviceusage.services.get`, `.list`) on the project, `roles/storage.objectViewer` on the state bucket | read-only |

**No project-wide Cloud Run role** for either identity: Encore's own services live in the same project.

**The Service Usage roles (ACA-987, 28 Nov).** `infra/gcp-app/vision-api.tf` turns on the Cloud Vision API
(SafeSearch, called by Encore's own service account; `images:annotate` needs no other role). A project that
was bootstrapped before this needs the two Service Usage roles first: rerun the same bootstrap command
(idempotent; only the two roles and their bindings are new) before the next apply, or that apply stops at
`google_project_service.vision` with a `serviceusage.services.enable` permission error.

**The scanner service is created by the bootstrap, not by CI** (CTO ruling 27 Nov). Creating a Cloud Run
service is checked on the project (the service has no name yet to bind to), and Cloud Run takes no
resource-name IAM condition, so the only way to keep `tf-deploy` off the project is that it never creates the
service. The script runs, once and only when the service is missing:

```bash
gcloud run deploy academorix-scan --image=us-docker.pkg.dev/cloudrun/container/hello --region=<region> \
  --service-account=academorix-scan@<project>.iam.gserviceaccount.com --no-allow-unauthenticated --ingress=all \
  --min-instances=0 --max-instances=1 --labels=app=academorix-scan,environment=<env>,managed-by=terraform \
  --project <project> --quiet
```

It is Google's public sample image with **no invoker** (nobody can call it) and no access to any bucket. The
first CI apply adopts it (the `import` block in `infra/gcp-app/main.tf`), sets the scanner image, settings,
deletion protection and Encore's `run.invoker`, all as in-place updates. Once the service is in state the
import block does nothing. A future change that would **replace** the service (its name or region) cannot
apply: deletion protection refuses it and `tf-deploy` cannot create a service; such a change starts with a
ruling and this owner step again.

Note: setting the bucket's IAM policy is what lets Terraform grant the scanner read access; it also
means tf-deploy could grant itself read access. That identity is reachable only from `main` through
this workflow inside the GitHub Environment (production: after `/approve`).

6. It prints three **repository variables** per environment (not secrets; they identify, they don't
   authenticate): `GCP_<ENV>_WIF_PROVIDER`, `GCP_<ENV>_DEPLOY_SA`, `GCP_<ENV>_PLAN_SA`, as ready
   `gh variable set … --repo academorix/academorix-legacy --body …` lines. Record them in Infisical
   first (as every other value), then run the three printed lines.

If the first staging apply fails with a permission error, read the error's permission and resource. On the
service: the resource-level `run.admin` should cover it (report it, do not widen). On an operation: that is
`academorixRunOperations`. Never grant `run.admin` (or any Cloud Run role) on the whole project: Encore's own
services live there.

**IAM condition grammar (owner's staging run, 27 Nov).** IAM conditions accept only `==` / `!=`,
`startsWith()`, `endsWith()` and `extract()` on `resource.name`; `contains()` fails with "undeclared reference
to 'contains'" and `matches()` is not offered either. At most 12 logic operators (`&&`, `||`, `!`) per
expression (IAM quotas). **Google's resource-attribute reference does not list Cloud Run** among the services
that give `resource.name` to conditions, and a `resource.name` clause is never read as granting access on a
service that does not provide it, so a condition on a `run.*` role grants nothing (CTO ruling 27 Nov). The
bootstrap therefore puts **no condition on any Cloud Run grant**: the scanner's are resource-level bindings on
the service (above), the ops root's are unconditioned in the ops tools' own projects (§13). Conditions remain
only on Cloud SQL, Secret Manager and Cloud Storage names, which Google lists; a test
(`packages/academorix/cli/__tests__/ci/infra-gcp.test.mjs`) refuses any other in every dry run.

**Propagation and reruns.** IAM is eventually consistent: right after a create, Google can answer that a new
service account "does not exist". The script polls each account it creates (every 3 s, up to 60 s) and
retries each `add-iam-policy-binding` once after 10 s on that answer. If a step still fails, rerun the same
command: the script is idempotent (existing items are left alone, an identical binding is a no-op), so it
picks up where it stopped.

## 4. Values to read before the first apply

Set in `envs/<env>.tfvars` by a one-line PR each (CI skips an environment with a notice until both are set):

- `care_files_bucket`: the Encore-managed care-files bucket in that project (`gcloud storage buckets
  list --project <project>`; the one whose name contains `care-files`).
- `encore_service_account`: Encore's Cloud Run service account. Production is already set
  (`encore-47f7290a@academorix-prod.iam.gserviceaccount.com`); staging: read it from the staging
  project's Cloud Run service (`gcloud run services list --project academorix-staging`).

## 5. First deploy, in order

1. Bootstrap staging (§3: it also creates the placeholder `academorix-scan` service), set its variables, set
   its tfvars values (§4).
2. Merge: `infra-gcp` builds the image on a hosted runner, runs the smoke test, pushes it to
   `europe-west1-docker.pkg.dev/academorix-staging/academorix-scan`, applies (the first apply adopts the
   placeholder and deploys the scanner over it). The job summary prints the staging `scan_url`.
3. Run the EICAR check (§7) on staging.
4. Bootstrap production, set its variables and `care_files_bucket`.
5. The next merge (or `workflow_dispatch` action=apply) applies staging, opens the approval issue,
   and after `/approve` builds and pushes the image to `me-central1-docker.pkg.dev/academorix-prod/academorix-scan`
   and applies production.

## 5a. Hard conditions of an apply (ACA-2149)

`infra/gcp-app/scripts/ci.sh ready-apply <env>` runs before the production apply (the `ready` step of
`apply-production`) and refuses with every reason at once. Staging applies, plans and drift checks keep
the plain `ready` check, so a pull request still shows its plan while a production apply is held; the
two "Both" rows are repeated for staging by Terraform's variable validation, not by the shell.

| Condition | Both | Production only |
| --- | --- | --- |
| `envs/<env>.tfvars` sets `care_files_bucket` and `encore_service_account` | yes | |
| the bucket name contains `care-files` (the Encore-managed bucket) and is not the dry-run placeholder | yes | |
| the Encore service account belongs to the environment's own project | yes | |
| project is `academorix-prod`, region is `me-central1` (Doha) | | yes |
| `scan_min_instances` is at least 1, `scan_max_instances` is not below it | | yes |
| the repository variable `GCP_PRODUCTION_SCAN_APPLY_OK` is exactly `true` | | yes |

The last row is the hold (Head of Engineering and CTO, 23 Nov): no production scanner apply until the
CTO has written "CTO: ready" on the run or pull request, with the commit, the changes and the
checks. Only the owner sets the variable, and only then. An agent never sets it. Unset, empty or any
other value refuses the apply, and the approval step cannot lift it. Terraform repeats the project,
region, account and image shape checks as variable validation, so a value that slips past the shell
check still fails the plan.

## 6. Turning scanning on (a one-line follow-up piece)

`services/platform/files/src/modules/files/services/scan-gcp.service.ts`, `GCP_SCANNER_BY_ENV_NAME`: replace the placeholder
`<STAGING_SCANNER_URL>` with the staging `scan_url` exactly as `terraform output -raw scan_url` prints
it (no trailing slash: it is also the ID token's audience), then, after the production apply and the
staging proof, `<PRODUCTION_SCANNER_URL>` with the production one. A placeholder, or anything
`isScannerUrl` refuses (not https, not an `academorix-scan-…run.app` host, a path or slash after the
host), means no scanner: uploads on that environment are refused (`files_scanning_unavailable`,
fail-closed). The region must match `GCP_REGION_BY_ENV_NAME`, or the backend ignores the scanner.
The change reaches the environment with the next backend deploy.

After that, the owner removes the `ScanAws*` secrets from the GCP environments (Encore Cloud,
environment secrets): they are never read there.

## 7. EICAR end-to-end check (staging)

After §6 for staging: upload a file containing only the EICAR test string, **named `.pdf`** (uploads
accept PDF and images only; a `.txt` is refused before any scan) through the staging app. Within a
minute or two it must end `infected` ("Failed the virus scan and was removed"), never downloadable.
Upload a normal PDF: it must become `clean` ("Ready") and open. A password-protected PDF:
`unscannable` ("Couldn't be checked for viruses (password-protected?) and was removed").
The container smoke test (`infra/gcp-app/scan/image/__tests__/smoke.mjs`) runs the same checks against
a fake bucket in every CI run.

## 8. Signatures and rate limits

- freshclam runs once at container start (best effort) and then as a daemon in each instance,
  12 checks a day (every 2 hours), from the official mirrors only. Never per request.
- freshclam honours the mirrors' rate limits (a 429 puts it in cool-down); production has one
  instance most of the time, staging none while idle.
- clamd reports the build time of its loaded daily signatures; when that is older than 24 hours the
  service answers 503 and the backend keeps the file pending (the sweeper alerts if it stays overdue).
- Moving the ClamAV base: change the digest in `scan/image/Dockerfile` (take it from Docker Hub
  `clamav/clamav:<version>`); the image tag changes, the PR plan shows the new image, merge applies.

## 9. Drift

Nightly, `terraform plan -detailed-exitcode` per environment with `tf-plan`. A difference opens or
updates an `infra-drift` issue and fails the job. Either someone changed a resource outside
Terraform (revert it, or encode it and let CI apply), or a change on `main` is waiting for its apply
or production approval. Encore manages the care-files bucket: if an Encore deploy removes the
scanner's read grant, drift shows it and the next apply restores it.

## 10. Rollback

- Code: revert the PR; the merge applies the previous image tag (still in the registry: the newest
  10 are kept) and settings.
- Fast, production: `workflow_dispatch` action=apply on `main` after the revert lands; the approval
  still applies.
- Stop scanning without removing the service: set the environment's `GCP_SCANNER_BY_ENV_NAME` entry
  back to `null` (uploads stay `scanning`, fail-closed).
- Never delete the service by hand (`deletion_protection` is on).

## 11. Cost

| Item | Monthly |
| --- | --- |
| production scanner: 1 instance always on, 1 vCPU / 3 GiB, CPU always allocated (me-central1) | about $75.69 (owner approved) |
| staging scanner: min 0, pays only while an instance runs | cents |
| Artifact Registry (about 0.5 GB per project) and state buckets | under $1 |

The PR body carries the figure read from the Cloud Billing pricing API for me-central1.

The ops root (§13) has its own bill of materials, `apps/academorix/docs/src/internal/runbooks/figentra-ops-cost.md`, priced per app from the GCP
pricing pages (27 Nov 2026), production only (no staging ops infra). Production with all three apps is about
$800 a month in a working month ($986 at the ceiling); the owner says yes per app before its production apply.

## 12. Request timeout of the API on `production-gcp` (ACA-2190, read-only finding, 24 Nov)

Why it matters: a request that runs longer than the gateway limit is cut with a 5xx while the work
goes on, so a long fan-out must never sit inside a request. The emergency alert hand-off therefore
runs in a job (`services/care/safety/src/modules/emergency/listeners/emergency-handoff.listener.ts`), and a request only stores it and answers.

What the repository says (config and docs read, nothing changed, no cloud command run):

| Service | Request timeout | Where |
| --- | --- | --- |
| Scanner (`academorix-scan`, Cloud Run) | 100 s (the backend waits 90 s) | `infra/gcp-app/scan/main.tf` `timeout_seconds = 100` |
| Any other service built with the module | 60 s default | `infra/gcp-modules/cloud-run-service/variables.tf` `timeout_seconds` |
| **The Encore API service on `production-gcp`** (project `academorix-prod`, region `me-central1`) | **not set in this repository** | the Cloud Run service is created by Encore Cloud's GCP deploy; no Terraform, workflow or runbook here states its `timeoutSeconds` |

So the gateway timeout of `production-gcp` is **not recorded anywhere in config or docs**. Cloud
Run's own default is 300 s; the 90 to 107 s of a 500-recipient chunk measured in
`/work/tmp/chk-2190m/results3.txt` is already past the ~100 s that Cloudflare allows a proxied request
(a 524), whatever the Cloud Run value is. To read the real value (owner or Build Box, read-only):

```bash
gcloud run services describe <encore service> --project academorix-prod --region me-central1 \
  --format='value(spec.template.spec.timeoutSeconds)'
```

Write the answer here when it is known. Until then treat 100 s as the limit for anything a person waits for.

## 13. The ops root (`figentra-ops`: Figentra Errors, Figentra Desk, Figentra CRM)

ACA-2121 (GlitchTip), ACA-2119 (Chatwoot), ACA-2122 (Twenty); CTO rulings 1, 5 and 6, the project-boundary
ruling (27 Nov) and the owner's **production-only** and **Figentra-wide** decisions (27 Nov). The ops tools are
**Figentra company-wide services** in the project **`figentra-ops`** (Figentra organization
`organizations/289941899649`, a sibling of `figentra-tools`, region `me-central1`):

| Service | Upstream | Host (FIGENTRA Cloudflare account, `figentra.com`) | Academorix inside it |
| --- | --- | --- | --- |
| **Figentra Errors** | GlitchTip 6.2.6 | `errors.figentra.com` (ingest paths Bypass) | an Errors project per Academorix app × environment |
| **Figentra Desk** | Chatwoot v4.19.1 | `desk.figentra.com` (widget and API paths Bypass per the v4.19.1 list, later) | the inbox "Academorix Support" (and a staging test inbox) |
| **Figentra CRM** | Twenty v2.57.1 | `crm.figentra.com` | the workspace "Academorix" |

The root moved from `infra/gcp-ops` (`academorix-ops`) to `infra/figentra-ops` (`figentra-ops`) on 27 Nov with
`git mv`, before anything was applied, so no state, project or resource is renamed in the cloud. The code is `infra/figentra-ops/`, one module
per app on a shared platform (network, one Cloud SQL instance, one Memorystore, the Resend key's secret). Each
app has its own runbook: `gcp-glitchtip.md`, `gcp-chatwoot.md`, `gcp-twenty.md`. Costs: `figentra-ops-cost.md`.

| Environment | Project | Region | State |
| --- | --- | --- | --- |
| production (the only one) | **`figentra-ops`**, the ops tools' own project (never `academorix-prod`) | `me-central1` | `gs://figentra-ops-tfstate/figentra-ops` |

**Production only (owner decision 27 Nov).** There is **no staging ops infra**: no staging tfvars, backend, CI
job, repository variable or bootstrap run. `ci.sh` refuses `staging`, the bootstrap refuses `--root figentra-ops
--env staging`, and variable validation accepts `environment = "production"` only. Staging apps use the
production instances:

- **GlitchTip: one instance, a project per environment.** Each Academorix app has a `staging` and a
  `production` project in GlitchTip; staging builds send to the staging project's DSN (`gcp-glitchtip.md` §2).
- **Chatwoot: one instance, a separate test inbox.** The staging support widget, when it is switched on, uses
  its own test inbox (its own website token) on the same instance (`gcp-chatwoot.md` §2).
- **Twenty: one instance.** Nothing in staging talks to it.

**The project is the boundary** (CTO ruling, 27 Nov, logged on FIG-88). Cloud Run takes no resource-name IAM
condition (§3, "IAM condition grammar"), so the ops deploy identity's Cloud Run role cannot be narrowed to the
ops apps' names inside a shared project. The ops project therefore holds the ops tools only, and
`tf-ops-deploy` / `tf-ops-plan` get `run.admin` / `run.viewer` on it **unconditioned**. Variable validation,
`ci.sh ready` and the bootstrap accept **exactly `figentra-ops`** for this root: never `academorix-prod`
(children's data), never `academorix-staging` (Encore and the scanner), never the old `academorix-ops`. The owner's first run (27 Nov) targeted
`academorix-staging` (`europe-west1`); what it left there is removed by §13.4.

### 13.1 What `infra/gcp-bootstrap.sh --root figentra-ops --env production` makes

Idempotent; `--dry-run` prints every command and changes nothing (CI runs it that way on every PR). For this
root the script accepts exactly `figentra-ops` in `me-central1`, refuses `--env staging`, and never creates a
project.

| Step | What | Why |
| --- | --- | --- |
| 0 | Prints the owner's `gcloud projects create <project>` and `gcloud billing projects link` lines, then stops if the project is not there | The project is the boundary: no shared IAM, no shared network with an app project |
| 1 | APIs: run, sqladmin, redis, secretmanager, artifactregistry, compute, servicenetworking, cloudscheduler, iam, iamcredentials, sts, storage, cloudresourcemanager, certificatemanager | Cloud Run reaches the private network by **Direct VPC egress**, so no `vpcaccess` connector (nothing to pay for or patch) |
| 2 | State bucket `<project>-tfstate`: versioned, uniform access, public access prevention; the ops identities reach its `figentra-ops/` prefix only | The project's own bucket |
| 3 | WIF pool `github`, provider `academorix-legacy`: this repository only; `attribute.gate = apply-production` only for a job of `infra-gcp.yml` on `main` in that GitHub Environment | The same mapping as gcp-app, in the ops project's own pool |
| 4 | `tf-ops-plan@` (any job of the repo) and `tf-ops-deploy@` (gate `apply-production` only); no keys | Their own pair in their own project: the ops root never uses gcp-app's `tf-plan` / `tf-deploy` and the other way round |
| 5 | Runtime accounts `figentra-{glitchtip,chatwoot,twenty}@` with `roles/cloudsql.client` + `roles/cloudsql.instanceUser` on the `figentra-ops` instance only (IAM condition) | The Cloud SQL Auth Proxy sidecar signs in as the account (IAM database auth, no password) |
| 5 | Artifact Registry `figentra-glitchtip`, `figentra-chatwoot`, `figentra-twenty`, `figentra-ops-shared` (docker, immutable tags, **no cleanup policy**); writer = `tf-ops-deploy` only | The image mirror's targets (`images.json`); every pinned digest stays there for a rollback |
| 5 | `tf-ops-deploy` grants, below | Cloud Run by the project; the rest scoped to the ops apps' names wherever Google takes a condition |

`tf-ops-deploy` (the plan identity gets the matching viewer role, under the same condition where there is one):

| Role | Scope |
| --- | --- |
| `roles/run.admin` (plan: `roles/run.viewer`) | the ops project, **unconditioned**: Cloud Run takes no resource-name condition, and the project holds the ops tools only. It covers the services, worker pools and jobs, their creates and their `run.invoker` IAM |
| `roles/cloudsql.admin` | the `figentra-ops` instance, its databases and users only |
| custom `figentraOpsSecretNames` | secrets `glitchtip-*`, `chatwoot-*`, `twenty-*`, `ops-*`: metadata and IAM only. **No** `versions.add` or `versions.access`: CI can never write or read a secret value |
| custom `figentraOpsBucketAdmin` | buckets `<project>-glitchtip-*`, `-chatwoot-*`, `-twenty-*`: settings and IAM, no object access |
| `roles/storage.objectAdmin` | the state bucket's `figentra-ops/` prefix only |
| `roles/iam.serviceAccountUser` | the three runtime accounts only (Cloud Run, the worker pools and the Scheduler job run as them) |
| `roles/artifactregistry.writer` | the four ops repositories only |
| custom `figentraOpsCreate` (project, unconditioned) | `cloudsql.instances.create`, `secretmanager.secrets.create`, `storage.buckets.create`: a create is checked before the resource has a name to match (the Cloud Run creates come with `run.admin`) |
| `roles/redis.admin`, `roles/cloudscheduler.admin`, `roles/compute.networkAdmin`, `roles/servicenetworking.networksAdmin` (project, unconditioned) | Memorystore, Cloud Scheduler and VPC networks take no resource-name condition |
| `roles/compute.loadBalancerAdmin`, `roles/compute.securityAdmin`, `roles/certificatemanager.editor` (project, unconditioned; plan: `compute.networkViewer`, `certificatemanager.viewer`) | the load-balancer path (`lb.tf`, CTO 27 Nov): serverless NEGs, backend services, URL map, HTTPS proxy, SSL policy, forwarding rule and address; the Cloud Armor policy; Google-managed certificates. None takes a resource-name condition |

Known limits, accepted (the project boundary is what makes them acceptable):

- The unconditioned roles (Cloud Run, Memorystore, Scheduler, VPC) reach everything in the ops project, which
  holds the ops tools only.
- Both roots' deploy identities accept the same gate (`apply-production`): GitHub's token names the workflow
  and environment but not the job, so any `infra-gcp.yml` job on `main` in that Environment could take either
  root's identity. The workflow picks one per job and the test (`packages/academorix/cli/__tests__/ci/infra-gcp.test.mjs`) checks that no
  job takes the other root's identity.
- Not granted on purpose: `roles/owner`, `editor`, `secretmanager.admin` / `secretAccessor` / `secretVersionAdder`,
  `storage.admin`, `iam.serviceAccountAdmin`, project IAM admin. The deploy identity never creates a service
  account or a project grant; the runtime accounts and their Cloud SQL roles come from this script.

**With no staging, the first production apply is the proof** (each is a one-line fix in the script if it
fails): the Cloud SQL, Secret Manager and bucket conditions are accepted with these resource names; worker pools
and Cloud Scheduler are available in `me-central1`; `figentraOpsCreate` plus `run.admin` cover every create
the plan makes; the load-balancer roles cover `lb.tf` (with Cloud Run's `run.admin` for the NEG's service). The
first apply runs with `serve = {}` (platform, data layer and the three certificates only), so a refusal there
touches no running app.

**The way in: the load-balancer path** (CTO, 27 Nov; `infra/figentra-ops/lb.tf`). Every ops service runs with
ingress `INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER`, so its `*.run.app` address is closed; the only way in is
Cloudflare (proxied DNS on `figentra.com`, Access) → a global external HTTPS load balancer whose Cloud Armor
policy admits Cloudflare's published ranges only (`cloudflare_ip_ranges` in the tfvars, copied from
<https://www.cloudflare.com/ips/>, never fetched at plan time) → a serverless NEG per serving app. Each host has a
Google-managed certificate (Certificate Manager, DNS authorization). Variable validation refuses any serving or
public app unless the ingress is LB-only, the load balancer is on and the Cloudflare list is not empty, and
`terraform test` (`infra/figentra-ops/__tests__/lb.tftest.hcl`, mocked provider, run in CI's `test` job) proves both
the refusals and the happy path. DNS and certificate records: `figentra-ops-cloudflare-access.md` §5.

### 13.2 CI (`infra-gcp.yml`)

| Job | figentra-ops (production only) |
| --- | --- |
| `test` | matrix root `figentra-ops`: fmt, `validate -backend=false`, shellcheck of `infra/figentra-ops/scripts/ci.sh`, the production bootstrap dry run |
| `plan` (PR) | matrix `figentra-ops` × production (the staging leg is excluded) with `FIGENTRA_OPS_PRODUCTION_PLAN_SA`, `-lock=false`, one sticky comment |
| `approve-ops-production` (main) | Only while `FIGENTRA_OPS_APPLY` is `true` (the switch below). `approve-production.yml`, its own `track: figentra-ops`: the owner's `/approve` |
| `apply-ops-production` | Only while `FIGENTRA_OPS_APPLY` is `true`, after the approval. Environment `production`, `tf-ops-deploy`; `ci.sh ready-apply production` repeats the switch inside the job; then the mirror of the `images.json` pins into `figentra-ops`'s registry (skopeo, `--all --preserve-digests`, digest re-checked) and `terraform apply` |
| `ops-apply-off` (main) | Only while `FIGENTRA_OPS_APPLY` is **not** `true`, in place of the two above: read-only `FIGENTRA_OPS_PRODUCTION_PLAN_SA`, `terraform plan -lock=false` into the job summary, under the line "figentra-ops apply is off: FIGENTRA_OPS_APPLY is not 'true' (the owner sets it after the cost yes; see apps/academorix/docs/src/internal/runbooks/gcp-infra.md)". Nothing is applied |
| `drift` (nightly) | matrix `figentra-ops` × production, read-only; a difference opens the `infra-drift` issue |

**The apply switch (`FIGENTRA_OPS_APPLY`).** A first figentra-ops apply creates Cloud SQL, billed from that minute
(`figentra-ops-cost.md` §3 and §7: about $251 a month with nothing serving); Memorystore follows only when Chatwoot or
Twenty serves (cost lever 2, §13.7). So a push to `main` (or `workflow_dispatch` action=apply) applies figentra-ops
only while the repository variable `FIGENTRA_OPS_APPLY` is `true` (set it as exactly `true`; GitHub's `==` ignores
case, and the job's own `ready-apply` check takes exactly `true`) **and** the owner approves the production run;
unset or any other value, the approval and apply show as skipped and `ops-apply-off` plans instead and says why.
The owner sets it right after the cost yes (§13.3 step 3); nobody else sets it, and no agent sets or reads it
through the API. Plan on pull requests and the nightly drift run whatever it says, and the gcp-app jobs never
look at it.

- **On:** GitHub → the repository → Settings → Secrets and variables → Actions → Variables → New repository
  variable, name `FIGENTRA_OPS_APPLY`, value `true` (or `gh variable set FIGENTRA_OPS_APPLY --body true`). The next push
  to `main` that touches `infra/figentra-ops`, or `workflow_dispatch` action=apply, opens the approval and, after
  `/approve`, applies production.
- **Off again:** delete the variable on the same page (or `gh variable delete FIGENTRA_OPS_APPLY`), or set it to
  anything but `true`. The next run plans only. An apply already running is not cancelled (never cut a
  half-done apply); what exists stays and is billed until a reviewed change removes it, and the nightly drift
  keeps checking it. Turning the switch off stops new applies, it does not delete anything.

Until production is bootstrapped (its `FIGENTRA_OPS_PRODUCTION_*` variables unset) or its tfvars lack a decision
(GlitchTip's `public_ingestion`), its plan, apply and drift steps are skipped with a notice.
`infra/figentra-ops/scripts/ci.sh ready production` prints why. Since the CTO's access rulings (27 Nov) the committed
tfvars carry every decision (`public_ingestion = true`, `chatwoot_public_access = false` with
`chatwoot_behind_cloudflare_access = false`, `twenty_public_access = false` with `twenty_setup_window = false`),
so a bootstrapped production plans and applies its data layer; nothing serves until `serve` names an app.

### 13.3 Owner checklist (about 15 minutes; production only)

1. **Read the dry run** (1 min): `infra/gcp-bootstrap.sh --root figentra-ops --env production --dry-run`. Nothing is
   changed.
2. **Create `figentra-ops` and bootstrap it** (7 min; OWNER steps): create the project in the Figentra
   organization and link the billing account, the two lines from step 0 (`gcloud projects create figentra-ops
   --name='Figentra ops' --organization=289941899649`, `gcloud billing projects link figentra-ops
   --billing-account=<BILLING_ACCOUNT_ID>`; the billing account is the owner's choice), then
   `infra/gcp-bootstrap.sh --root figentra-ops --env production`, answer `y`, set the three
   `gh variable set FIGENTRA_OPS_PRODUCTION_*` lines it prints and record them in Infisical. If a step fails part
   way (for example a new account not visible yet), rerun the same command: it is idempotent and resumes. From
   now on a merge that touches `infra/figentra-ops` plans production (`ops-apply-off`) but applies nothing until
   step 3.
3. **Cost yes, then the apply switch** (1 min): give the cost yes (`figentra-ops-cost.md` §3 and §7; the first
   apply bills the platform whatever serves). Right after it, set the repository variable
   `FIGENTRA_OPS_APPLY=true`: GitHub → Settings → Secrets and variables → Actions → Variables → New repository
   variable (or `gh variable set FIGENTRA_OPS_APPLY --body true`). The next merge that touches `infra/figentra-ops` (or
   `workflow_dispatch` action=apply) opens the production approval; `/approve` applies. To turn it off again:
   delete the variable there (or `gh variable delete FIGENTRA_OPS_APPLY`) or set any other value; the next run plans
   only, an apply already running finishes, and nothing is deleted (§13.2, "The apply switch").
4. **Clean up `academorix-staging`** (5 min), any time after step 2: §13.4 (the old first run's leftovers). §13.4
   is kept exactly as written on 27 Nov; its precondition about an `figentra-ops-staging` bootstrap and
   staging variables is superseded by the production-only decision: there is no ops staging to wait for, so
   run it once step 2 is green (the two read-only checks at its start still come first).
5. **Values and yes** (2 min, when each app is to serve): the secret values in Infisical (GlitchTip secret key,
   Chatwoot `SECRET_KEY_BASE`, HMAC token and the three `chatwoot-ar-encryption-*`, Twenty `APP_SECRET` and
   `ENCRYPTION_KEY`, the Resend SMTP key, a Resend key whose account has `figentra.com` verified: the apps
   send as `errors@`, `desk@` and `crm@figentra.com`); the cost yes per app (`figentra-ops-cost.md` §7). DNS in
   the FIGENTRA Cloudflare account (CTO, `figentra-ops-cloudflare-access.md` §5): the three `_acme-challenge`
   CNAMEs (output `certificate_dns_records`, DNS only) right after the first apply, and the proxied `A`
   records `errors`, `desk`, `crm` to `load_balancer_ip` once the first app serves. Chatwoot's super-admin step
   and Twenty's setup window have no private path (CTO, 27 Nov: no second ingress, no `gcloud run services
   proxy`): they go through the same load balancer behind their own admin-only Access applications (the same
   §5).
6. **Cloudflare Access** (CTO, 27 Nov; Idris through the Cloudflare API after the first ops apply, not in
   code; the exact bodies and DNS records in `figentra-ops-cloudflare-access.md`): GlitchTip's web UI with the
   ingest paths bypassed (`gcp-glitchtip.md` §2) before the first DSN; Chatwoot's whole host before
   `chatwoot_public_access = true` (`gcp-chatwoot.md` §2; the widget paths bypassed only when the widget is
   switched on); Chatwoot's `/super_admin`, `/installation` and `/monitoring/sidekiq` in their own application
   (named admins only, MFA, session 1h) at the same time; Twenty's whole host before `twenty_public_access =
   true` (`gcp-twenty.md` §2), plus `Figentra CRM (setup)` (the same admin-only policy) before
   `twenty_setup_window = true`, deleted when the window closes.
7. **Database ownership** (CTO ruling 4, about 10 minutes): after the first production apply and before any
   `serve` entry, the SQL step in §13.6, its check, then `db_ownership_done = true`.

Rollback, drift and the hold work as for gcp-app (§9, §10, §5a); never apply, import or delete by hand (the one
exception is §13.4, the owner's removal of the old staging run's leftovers).

### 13.4 Cleanup: what the first `--root gcp-ops --env staging` run left in `academorix-staging`

The owner's first staging run (27 Nov, the script as of 60a7614032 / 7823edf222) targeted `academorix-staging`,
before the ops tools got their own staging project. Agents delete nothing; **the owner runs this, and only after
the `academorix-ops-staging` bootstrap is green and the `GCP_OPS_STAGING_*` variables point at it** (§13.3 step
3). That run may have stopped part way (the `contains()` condition, an account not yet visible), so some items
may not exist: a `NOT_FOUND` / "not found" answer means that item was never made; go on to the next line.

**First, two read-only checks.** If either shows anything, stop and ask: a CI apply has run against
`academorix-staging` and Terraform-made resources exist there.

```bash
gcloud storage ls gs://academorix-staging-tfstate/gcp-ops/
gcloud run services list --project academorix-staging --region europe-west1 --filter='metadata.name ~ ^academorix-(glitchtip|chatwoot|twenty)'
```

What that run made, and what happens to each:

| Item | Made by step | Action |
| --- | --- | --- |
| APIs run, artifactregistry, iam, iamcredentials, sts, storage, cloudresourcemanager | 1 | **Keep. Never disable**: gcp-app (the scanner, its CI identities and WIF) uses every one of them in `academorix-staging` |
| APIs sqladmin, redis, secretmanager, compute, servicenetworking, cloudscheduler | 1 | **Keep, disable none.** Encore's staging environment in the same project very likely uses them (Cloud SQL, Memorystore, Secret Manager, the VPC, cron); an enabled API costs nothing, and disabling one Encore needs would break staging |
| Bucket `gs://academorix-staging-tfstate` | 2 | **Keep**: it is gcp-app's state bucket (`gcp-app/` prefix). Only the two ops bindings on it go (below) |
| WIF pool `github`, provider `academorix-legacy` | 3 | **Keep**: gcp-app's `tf-plan` / `tf-deploy` use the same pool and provider (the ops run created or updated them to the same values). The ops accounts' `workloadIdentityUser` bindings sit on those accounts and go with them |
| Accounts `tf-ops-plan@`, `tf-ops-deploy@`, `academorix-glitchtip@`, `academorix-chatwoot@`, `academorix-twenty@` | 4, 5 | Remove their bindings, then delete them (below) |
| Artifact Registry `academorix-glitchtip`, `academorix-chatwoot`, `academorix-twenty`, `academorix-ops-shared` (`europe-west1`) | 5 | Delete (any mirrored images go with them; the pins are in `images.json`) |
| Custom roles `academorixOpsCreate`, `academorixOpsSecretNames`, `academorixOpsSecretView`, `academorixOpsBucketAdmin`, `academorixOpsBucketView`, `academorixOpsNetworkView` (six) | 5 | Delete |
| Project bindings of the five accounts (Cloud SQL client / instance user, the ops roles above, `run.*` with conditions) | 5 | Remove (below) |

The commands, in this order (`--all` removes every binding of that member and role, whatever its condition):

```bash
# 1. Project bindings: tf-ops-deploy
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-deploy@academorix-staging.iam.gserviceaccount.com --role=projects/academorix-staging/roles/academorixOpsCreate --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-deploy@academorix-staging.iam.gserviceaccount.com --role=roles/cloudsql.admin --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-deploy@academorix-staging.iam.gserviceaccount.com --role=roles/run.admin --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-deploy@academorix-staging.iam.gserviceaccount.com --role=projects/academorix-staging/roles/academorixOpsSecretNames --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-deploy@academorix-staging.iam.gserviceaccount.com --role=projects/academorix-staging/roles/academorixOpsBucketAdmin --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-deploy@academorix-staging.iam.gserviceaccount.com --role=roles/redis.admin --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-deploy@academorix-staging.iam.gserviceaccount.com --role=roles/cloudscheduler.admin --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-deploy@academorix-staging.iam.gserviceaccount.com --role=roles/compute.networkAdmin --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-deploy@academorix-staging.iam.gserviceaccount.com --role=roles/servicenetworking.networksAdmin --all --quiet
# 2. Project bindings: tf-ops-plan
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-plan@academorix-staging.iam.gserviceaccount.com --role=roles/cloudsql.viewer --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-plan@academorix-staging.iam.gserviceaccount.com --role=roles/run.viewer --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-plan@academorix-staging.iam.gserviceaccount.com --role=projects/academorix-staging/roles/academorixOpsSecretView --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-plan@academorix-staging.iam.gserviceaccount.com --role=projects/academorix-staging/roles/academorixOpsBucketView --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-plan@academorix-staging.iam.gserviceaccount.com --role=roles/redis.viewer --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-plan@academorix-staging.iam.gserviceaccount.com --role=roles/cloudscheduler.viewer --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-plan@academorix-staging.iam.gserviceaccount.com --role=roles/compute.networkViewer --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-ops-plan@academorix-staging.iam.gserviceaccount.com --role=projects/academorix-staging/roles/academorixOpsNetworkView --all --quiet
# 3. Project bindings: the three runtime accounts (Cloud SQL on the academorix-ops instance)
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:academorix-glitchtip@academorix-staging.iam.gserviceaccount.com --role=roles/cloudsql.client --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:academorix-glitchtip@academorix-staging.iam.gserviceaccount.com --role=roles/cloudsql.instanceUser --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:academorix-chatwoot@academorix-staging.iam.gserviceaccount.com --role=roles/cloudsql.client --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:academorix-chatwoot@academorix-staging.iam.gserviceaccount.com --role=roles/cloudsql.instanceUser --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:academorix-twenty@academorix-staging.iam.gserviceaccount.com --role=roles/cloudsql.client --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:academorix-twenty@academorix-staging.iam.gserviceaccount.com --role=roles/cloudsql.instanceUser --all --quiet
# 4. The two ops bindings on gcp-app's state bucket (the bucket itself stays)
gcloud storage buckets remove-iam-policy-binding gs://academorix-staging-tfstate --member=serviceAccount:tf-ops-deploy@academorix-staging.iam.gserviceaccount.com --role=roles/storage.objectAdmin --all --project academorix-staging
gcloud storage buckets remove-iam-policy-binding gs://academorix-staging-tfstate --member=serviceAccount:tf-ops-plan@academorix-staging.iam.gserviceaccount.com --role=roles/storage.objectViewer --all --project academorix-staging
# 5. The five accounts (their own act-as and workload-identity bindings go with them)
gcloud iam service-accounts delete tf-ops-deploy@academorix-staging.iam.gserviceaccount.com --project academorix-staging --quiet
gcloud iam service-accounts delete tf-ops-plan@academorix-staging.iam.gserviceaccount.com --project academorix-staging --quiet
gcloud iam service-accounts delete academorix-glitchtip@academorix-staging.iam.gserviceaccount.com --project academorix-staging --quiet
gcloud iam service-accounts delete academorix-chatwoot@academorix-staging.iam.gserviceaccount.com --project academorix-staging --quiet
gcloud iam service-accounts delete academorix-twenty@academorix-staging.iam.gserviceaccount.com --project academorix-staging --quiet
# 6. The four image repositories
gcloud artifacts repositories delete academorix-glitchtip --location=europe-west1 --project academorix-staging --quiet
gcloud artifacts repositories delete academorix-chatwoot --location=europe-west1 --project academorix-staging --quiet
gcloud artifacts repositories delete academorix-twenty --location=europe-west1 --project academorix-staging --quiet
gcloud artifacts repositories delete academorix-ops-shared --location=europe-west1 --project academorix-staging --quiet
# 7. The six custom roles (Google keeps a deleted role for 7 days, then removes it; the ids are not reused here)
gcloud iam roles delete academorixOpsCreate --project academorix-staging --quiet
gcloud iam roles delete academorixOpsSecretNames --project academorix-staging --quiet
gcloud iam roles delete academorixOpsSecretView --project academorix-staging --quiet
gcloud iam roles delete academorixOpsBucketAdmin --project academorix-staging --quiet
gcloud iam roles delete academorixOpsBucketView --project academorix-staging --quiet
gcloud iam roles delete academorixOpsNetworkView --project academorix-staging --quiet
```

**Only if a gcp-app bootstrap (`--env staging` or `--env production`) ran before 27 Nov's ruling**, its old
scanner grants are left too (the new bootstrap no longer makes them): a conditioned `run.admin` / `run.viewer`
on the project (which granted nothing) and the custom `academorixRunCreate` (`run.services.create`). Rerun the
gcp-app bootstrap first (it creates the service and the resource-level grants), then, per project
(`academorix-staging` shown):

```bash
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-deploy@academorix-staging.iam.gserviceaccount.com --role=roles/run.admin --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-plan@academorix-staging.iam.gserviceaccount.com --role=roles/run.viewer --all --quiet
gcloud projects remove-iam-policy-binding academorix-staging --member=serviceAccount:tf-deploy@academorix-staging.iam.gserviceaccount.com --role=projects/academorix-staging/roles/academorixRunCreate --all --quiet
gcloud iam roles delete academorixRunCreate --project academorix-staging --quiet
```

These four touch project-level bindings only: the new resource-level bindings on the `academorix-scan` service
are not affected.

### 13.5 Redis: AUTH off, TLS (CTO ruling 3, 27 Nov)

| | Production (`figentra-ops`, the only environment) |
| --- | --- |
| AUTH | off |
| In-transit encryption (`redis_transit_encryption_mode`) | `SERVER_AUTHENTICATION`: TLS on port 6378, server certificate from the instance's own CA (the only value `variables.tf` accepts) |
| URL the apps get | `rediss://<host>:6378/<index>` |
| CA | the instance's `server_ca_certs` (`local.redis` in `main.tf`), every CA listed, joined into `REDIS_CA_PEM` (a plain env value: a CA certificate is public) |

- **Why AUTH stays off.** An AUTH string is a secret value: Terraform would hold it in state and would have to
  write it into Secret Manager, against "names only". The private network is the boundary (private services
  access; the only clients are the ops Cloud Run services on `figentra-ops-run`).
- **How the apps trust the CA.** Chatwoot v4.19.1 verifies the Redis peer unless `REDIS_OPENSSL_VERIFY_MODE=none`
  (never set) against OpenSSL's default store, which reads `SSL_CERT_FILE`: a start-up shim copies the image's
  system bundle (Resend and webhooks still need it), adds the Redis CA and runs the image's entrypoint. Twenty
  v2.57.1 opens `rediss://` with ioredis and Node's default checks; the shim writes the CA to a file and sets
  `NODE_EXTRA_CA_CERTS`. Neither app turns certificate checks off (tests refuse `VERIFY_NONE`,
  `REDIS_OPENSSL_VERIFY_MODE`, `NODE_TLS_REJECT_UNAUTHORIZED`, `rejectUnauthorized`). The certificate is
  checked against the instance's IP, as Google's own client sample does.
- **Fixed at creation.** Memorystore sets in-transit encryption only when the instance is created; a change
  replaces it, which `deletion_protection` refuses. `variables.tf` refuses anything but TLS, so the apply that
  first serves Chatwoot or Twenty creates it with TLS (cost lever 2: no Redis before).
- **CA rotation.** A CA is valid 10 years; five years in, Memorystore lists a new CA beside the old one. The
  next apply (or the nightly drift, which then shows a difference) passes both, and a new revision trusts both.
  The server certificate itself rotates every 180 days with a few seconds' reconnect; both apps reconnect.
- **Cost.** TLS adds no charge (`apps/academorix/docs/src/internal/runbooks/figentra-ops-cost.md`), only some CPU per connection.
- **Check after the first serve** (with no staging, this is the first place the path runs): the Chatwoot web
  and worker logs show no `SSL_connect` or `certificate verify failed`, an agent's dashboard updates live
  (Action Cable over Redis), a Sidekiq job runs (a test mail); Twenty's `/healthz` answers and a workflow run
  completes (BullMQ).

### 13.6 Database ownership before production serves (CTO ruling 4, 27 Nov)

No app user is ever in `cloudsqlsuperuser` (there is no staging ops infra). In production (`figentra-ops`)
the apps' IAM database users are created with no role (`database_roles = []` in `app-base`), and **production must not serve any app until
the step below is done and checked**. Terraform holds the order: `db_ownership_done` defaults to `false`, and
the root refuses any `serve` entry in production while it is `false` (a validation in `variables.tf`).

Order: (1) the first production apply with `serve = {}` creates the instance, the three databases and the
three IAM users; (2) the owner sets a password for the built-in `postgres` user in the console (Cloud SQL →
`figentra-ops` → Users; kept in the owner's password manager, never in Infisical, the repository or chat);
(3) the owner runs the SQL below as `postgres` in Cloud SQL Studio (or `psql` through the Auth Proxy from a
machine on the ops network); (4) the check below; (5) a pull request sets `db_ownership_done = true` in
`envs/production.tfvars`; only then may `serve` name an app.

Connected to the database `postgres`:

```sql
-- Nobody but its own app connects to each database (PUBLIC has CONNECT and TEMP by default).
REVOKE ALL ON DATABASE glitchtip FROM PUBLIC;
REVOKE ALL ON DATABASE chatwoot FROM PUBLIC;
REVOKE ALL ON DATABASE twenty FROM PUBLIC;

-- Each app's IAM user owns its own database only (and, through pg_database_owner, its public schema).
-- ALTER DATABASE ... OWNER TO needs CREATEDB (postgres has it) and membership in the new owner, held
-- only for the statement.
GRANT "figentra-glitchtip@figentra-ops.iam" TO postgres;
ALTER DATABASE glitchtip OWNER TO "figentra-glitchtip@figentra-ops.iam";
REVOKE "figentra-glitchtip@figentra-ops.iam" FROM postgres;

GRANT "figentra-chatwoot@figentra-ops.iam" TO postgres;
ALTER DATABASE chatwoot OWNER TO "figentra-chatwoot@figentra-ops.iam";
REVOKE "figentra-chatwoot@figentra-ops.iam" FROM postgres;

GRANT "figentra-twenty@figentra-ops.iam" TO postgres;
ALTER DATABASE twenty OWNER TO "figentra-twenty@figentra-ops.iam";
REVOKE "figentra-twenty@figentra-ops.iam" FROM postgres;

-- No app user is in cloudsqlsuperuser (Terraform never grants it in production; this makes sure).
REVOKE cloudsqlsuperuser FROM "figentra-glitchtip@figentra-ops.iam";
REVOKE cloudsqlsuperuser FROM "figentra-chatwoot@figentra-ops.iam";
REVOKE cloudsqlsuperuser FROM "figentra-twenty@figentra-ops.iam";
```

Then the extensions, which in Cloud SQL only a `cloudsqlsuperuser` member may create. Each app's migrations
run `CREATE EXTENSION IF NOT EXISTS`, which passes once the extension exists. Connected to each database in turn:

```sql
-- database glitchtip (GlitchTip 6.2.6: TrigramExtension in apps/issue_events and apps/logs migrations)
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- database chatwoot (Chatwoot v4.19.1 db/schema.rb; plpgsql is already there)
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- database twenty (Twenty v2.57.1 src/database/scripts/setup-db.ts; the FDW extensions stay off)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS citext;
```

If PostgreSQL 16 refuses a `GRANT "<app user>" TO postgres` (a role may grant only roles it administers), do not
widen anything: instead give the app user full rights in its own database without owning it, connected to
that database (`chatwoot` shown; the same for the other two):

```sql
GRANT CONNECT, CREATE, TEMPORARY ON DATABASE chatwoot TO "figentra-chatwoot@figentra-ops.iam";
GRANT ALL ON SCHEMA public TO "figentra-chatwoot@figentra-ops.iam";
```

**Check** (as `postgres`, connected to `postgres`); production may serve only when all three hold:

```sql
-- 1. each database is owned by its own app (or, with the fallback, the app holds CONNECT and CREATE on it)
SELECT datname, pg_get_userbyid(datdba) AS owner, datacl
FROM pg_database WHERE datname IN ('glitchtip', 'chatwoot', 'twenty');
-- 2. no app user is in cloudsqlsuperuser: must return no rows
SELECT r.rolname FROM pg_auth_members m
JOIN pg_roles r ON r.oid = m.member JOIN pg_roles g ON g.oid = m.roleid
WHERE g.rolname = 'cloudsqlsuperuser' AND r.rolname LIKE 'academorix-%';
-- 3. postgres kept no membership in an app user: must return no rows
SELECT g.rolname FROM pg_auth_members m
JOIN pg_roles r ON r.oid = m.member JOIN pg_roles g ON g.oid = m.roleid
WHERE r.rolname = 'postgres' AND g.rolname LIKE 'academorix-%';
```

and in each database `SELECT extname FROM pg_extension;` lists the extensions above. A later upgrade that
adds an extension (read the app's upgrade notes first) needs the same `CREATE EXTENSION` by `postgres` before
its apply. A restore that drops and recreates a database (the app runbooks' restore steps) repeats this step
for that database before the app serves again.

### 13.7 Cost levers (production only)

The staging levers went with staging (owner decision 27 Nov: no staging ops infra). What stays, all in
production; the money is in `figentra-ops-cost.md` §7 and §8:

| Lever | Production |
| --- | --- |
| 1. Auth Proxy sidecar size (`cloud_sql_proxy_cpu` / `cloud_sql_proxy_memory`, no default) | `"1"` / `"256Mi"`; a quarter vCPU would be a later, separate pull request (no staging to prove it first, so it is measured in production) |
| 2. Memorystore only while `serve` names `chatwoot` or `twenty` (`local.redis_needed`) | created with the first of the two to serve, then kept: deletion protection on |

Every running service, worker pool and job keeps `deletion_protection = true`, and so do Cloud SQL and
Memorystore. Turning an app off therefore starts with a reviewed change to its `deletion_protection` line;
what then goes is the running services (and Memorystore when neither Chatwoot nor Twenty still serves); its
database, IAM database user, bucket and Secret Manager secrets stay (`app-base` never depends on `serve`). If
such a plan shows a delete of a database, a bucket, a secret or a database user, stop: the pull request is not
merged.
