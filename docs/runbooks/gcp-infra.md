# Google Cloud infrastructure (Terraform) — runbook

ACA-2103 piece 2. Everything Academorix runs on Google Cloud outside Encore is Terraform, applied by
CI only (`.github/workflows/infra-gcp.yml`). Nobody applies by hand. The owner's only manual steps are
the one-time bootstrap per project (§3) and the production approval per release; for the ops root
(gcp-ops) also the apply switch `GCP_OPS_APPLY`, set right after the cost yes (§13.2, §13.3).

The first resource is **academorix-scan**: ClamAV (clamd) on Cloud Run that scans uploads in the
environment's own care-files bucket, in the same project and region (piece 1, the backend provider,
is `services/platform/files/scan-gcp.ts`).

## 1. Layout

```
infra/
  gcp-bootstrap.sh              owner, once per project and root (§3 gcp-app, §13 --root gcp-ops); --dry-run prints only
  gcp-modules/                  modules shared by every GCP root (gcp-app, gcp-ops)
    cloud-run-service/          Cloud Run v2 service, IAM required, authoritative run.invoker
    cloud-run-worker-pool/      Cloud Run v2 worker pool (background workers: Sidekiq, Twenty's worker)
  gcp-ops/                      root: the ops tools GlitchTip, Chatwoot, Twenty (§13; own project in production)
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
> passed.** The first staging apply is the proof for three Google IAM details this design relies
> on and that are not confirmed from the documentation: whether `run.services.create` is checked
> against the new service's name; the resource-name format Cloud Run uses in IAM conditions
> (`resource.name`); and whether `has()` and the ternary are accepted in the Workload Identity
> attribute mapping. If any of the three fails on staging, fix it on staging (the fix path for each
> is below) before production is touched.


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
   `academorix-scan` (docker, immutable tags, keep the 10 newest, delete older than 30 days), and:

| Identity | Grant | Scope |
| --- | --- | --- |
| tf-deploy | `roles/run.admin` | project, IAM condition: the `academorix-scan` service only |
| tf-deploy | custom `academorixRunCreate` (`run.services.create`, `run.operations.get`) | project (create is checked before the service exists; it can only run as `academorix-scan@`, the one account it may act as) |
| tf-deploy | `roles/iam.serviceAccountUser` | `academorix-scan@` only |
| tf-deploy | `roles/artifactregistry.writer` | the `academorix-scan` repository only |
| tf-deploy | custom `academorixBucketIamAdmin` (get / get+set IAM policy) | the care-files bucket only |
| tf-deploy | `roles/storage.objectAdmin` | the state bucket only |
| tf-plan | `roles/run.viewer` (same condition), `roles/iam.serviceAccountViewer` on `academorix-scan@`, custom `academorixBucketIamView` on the care-files bucket, `roles/storage.objectViewer` on the state bucket | read-only |

Note: setting the bucket's IAM policy is what lets Terraform grant the scanner read access; it also
means tf-deploy could grant itself read access. That identity is reachable only from `main` through
this workflow inside the GitHub Environment (production: after `/approve`).

6. It prints three **repository variables** per environment (not secrets; they identify, they don't
   authenticate): `GCP_<ENV>_WIF_PROVIDER`, `GCP_<ENV>_DEPLOY_SA`, `GCP_<ENV>_PLAN_SA`, as ready
   `gh variable set … --repo academorix/academorix-legacy --body …` lines. Record them in Infisical
   first (as every other value), then run the three printed lines.

If the first staging apply fails with a permission error on create (if Cloud Run checks
`run.services.create` against a resource the condition doesn't match), read the error's permission
and resource name; add only that permission to `academorixRunCreate` and run again. Never widen
`run.admin` to the whole project: Encore's own services live there.

## 4. Values to read before the first apply

Set in `envs/<env>.tfvars` by a one-line PR each (CI skips an environment with a notice until both are set):

- `care_files_bucket`: the Encore-managed care-files bucket in that project (`gcloud storage buckets
  list --project <project>`; the one whose name contains `care-files`).
- `encore_service_account`: Encore's Cloud Run service account. Production is already set
  (`encore-47f7290a@academorix-prod.iam.gserviceaccount.com`); staging: read it from the staging
  project's Cloud Run service (`gcloud run services list --project academorix-staging`).

## 5. First deploy, in order

1. Bootstrap staging (§3), set its variables, set its tfvars values (§4).
2. Merge: `infra-gcp` builds the image on a hosted runner, runs the smoke test, pushes it to
   `europe-west1-docker.pkg.dev/academorix-staging/academorix-scan`, applies. The job summary prints
   the staging `scan_url`.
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

`services/platform/files/scan-gcp.ts`, `GCP_SCANNER_BY_ENV_NAME`: replace the placeholder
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
The container smoke test (`infra/gcp-app/scan/image/test/smoke.mjs`) runs the same checks against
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

The ops root (§13) has its own bill of materials, `docs/runbooks/gcp-ops-cost.md`, priced per app and per
environment from the GCP pricing pages (27 Nov 2026). Production with all three apps is about $800 a month in
a working month ($986 at the ceiling), staging about $478 ($611); the owner says yes per app before its
production apply.

## 12. Request timeout of the API on `production-gcp` (ACA-2190, read-only finding, 24 Nov)

Why it matters: a request that runs longer than the gateway limit is cut with a 5xx while the work
goes on, so a long fan-out must never sit inside a request. The emergency alert hand-off therefore
runs in a job (`services/care/safety/emergency-handoff.ts`), and a request only stores it and answers.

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

## 13. The ops root (`gcp-ops`: GlitchTip, Chatwoot, Twenty)

ACA-2121 (GlitchTip), ACA-2119 (Chatwoot), ACA-2122 (Twenty); CTO rulings 1, 5 and 6 (27 Nov). The code is
`infra/gcp-ops/`, one module per app on a shared platform (network, one Cloud SQL instance, one Memorystore,
the Resend key's secret). Each app has its own runbook: `gcp-glitchtip.md`, `gcp-chatwoot.md`,
`gcp-twenty.md`. Costs: `gcp-ops-cost.md`.

| Environment | Project | Region | State |
| --- | --- | --- | --- |
| staging | `academorix-staging` (shared with gcp-app and Encore; fake data only) | `europe-west1` | `gs://academorix-staging-tfstate/gcp-ops` (the bucket gcp-app made) |
| production | **`academorix-ops`**, the ops tools' own project (never `academorix-prod`) | `me-central1` | `gs://academorix-ops-tfstate/gcp-ops` |

### 13.1 What `infra/gcp-bootstrap.sh --root gcp-ops` makes

Idempotent; `--dry-run` prints every command and changes nothing (CI runs it that way on every PR). The
script refuses `--project academorix-prod` for this root and never creates a project.

| Step | What | Why |
| --- | --- | --- |
| 0 (production only) | Prints the owner's `gcloud projects create academorix-ops` and `gcloud billing projects link` lines, then stops if the project is not there | The project is the boundary from the children's data: no shared IAM, no shared network |
| 1 | APIs: run, sqladmin, redis, secretmanager, artifactregistry, compute, servicenetworking, cloudscheduler, iam, iamcredentials, sts, storage, cloudresourcemanager | Cloud Run reaches the private network by **Direct VPC egress**, so no `vpcaccess` connector (nothing to pay for or patch) |
| 2 | State bucket `<project>-tfstate`: versioned, uniform access, public access prevention | Staging reuses gcp-app's bucket under the `gcp-ops/` prefix |
| 3 | WIF pool `github`, provider `academorix-legacy`: this repository only; `attribute.gate = apply-<env>` only for a job of `infra-gcp.yml` on `main` in that GitHub Environment | The same pool and mapping as gcp-app; in staging the script updates the existing provider to the same values |
| 4 | `tf-ops-plan@` (any job of the repo) and `tf-ops-deploy@` (gate `apply-<env>` only); no keys | Their own pair: the ops root never uses gcp-app's `tf-plan` / `tf-deploy` and the other way round |
| 5 | Runtime accounts `academorix-{glitchtip,chatwoot,twenty}@` with `roles/cloudsql.client` + `roles/cloudsql.instanceUser` on the `academorix-ops` instance only (IAM condition) | The Cloud SQL Auth Proxy sidecar signs in as the account (IAM database auth, no password) |
| 5 | Artifact Registry `academorix-glitchtip`, `academorix-chatwoot`, `academorix-twenty`, `academorix-ops-shared` (docker, immutable tags, **no cleanup policy**); writer = `tf-ops-deploy` only | The image mirror's targets (`images.json`); every pinned digest stays there for a rollback |
| 5 | `tf-ops-deploy` grants, below | Scoped to the ops apps' names wherever Google takes a condition |

`tf-ops-deploy` (the plan identity gets the matching viewer role under the same condition):

| Role | Scope |
| --- | --- |
| `roles/cloudsql.admin` | the `academorix-ops` instance, its databases and users only |
| `roles/run.admin` | Cloud Run services, worker pools and jobs whose name contains `academorix-glitchtip`, `academorix-chatwoot` or `academorix-twenty` |
| custom `academorixOpsSecretNames` | secrets `glitchtip-*`, `chatwoot-*`, `twenty-*`, `ops-*`: metadata and IAM only. **No** `versions.add` or `versions.access`: CI can never write or read a secret value |
| custom `academorixOpsBucketAdmin` | buckets `<project>-glitchtip-*`, `-chatwoot-*`, `-twenty-*`: settings and IAM, no object access |
| `roles/storage.objectAdmin` | the state bucket's `gcp-ops/` prefix only |
| `roles/iam.serviceAccountUser` | the three runtime accounts only (Cloud Run, the worker pools and the Scheduler job run as them) |
| `roles/artifactregistry.writer` | the four ops repositories only |
| custom `academorixOpsCreate` (project, unconditioned) | `run.services/workerpools/jobs.create`, `run.operations.get`, `cloudsql.instances.create`, `secretmanager.secrets.create`, `storage.buckets.create`: a create is checked before the resource has a name to match |
| `roles/redis.admin`, `roles/cloudscheduler.admin`, `roles/compute.networkAdmin`, `roles/servicenetworking.networksAdmin` (project, unconditioned) | Memorystore, Cloud Scheduler and VPC networks take no resource-name condition |

Known limits, accepted (CTO ruling 1 is what makes them acceptable):

- In `academorix-ops` the project is the boundary: it holds the ops tools only, so the four unconditioned
  roles reach nothing else. In `academorix-staging` they reach every Memorystore instance, Scheduler job and
  VPC network of the staging project (fake data only); the script prints this warning.
- In staging both roots' deploy identities accept the same gate (`apply-staging`): GitHub's token names the
  workflow and environment but not the job, so any `infra-gcp.yml` job on `main` in Environment `staging` may
  take either. The workflow picks one per job and the test (`ci/scripts/infra-gcp.test.mjs`) checks that no
  job takes the other root's identity. Production has no overlap: the two roots live in different projects.
- Not granted on purpose: `roles/owner`, `editor`, `secretmanager.admin` / `secretAccessor` / `secretVersionAdder`,
  `storage.admin`, `iam.serviceAccountAdmin`, project IAM admin. The deploy identity never creates a service
  account or a project grant; the runtime accounts and their Cloud SQL roles come from this script.

To prove on the **first staging apply** (each is a one-line fix in the script if it fails):
the Cloud SQL, Secret Manager and bucket conditions are accepted with these resource names; worker pools and
Cloud Scheduler are available in the region; `academorixOpsCreate` covers every create the plan makes.

### 13.2 CI (`infra-gcp.yml`)

| Job | gcp-ops |
| --- | --- |
| `test` | matrix root `gcp-ops`: fmt, `validate -backend=false`, shellcheck of `infra/gcp-ops/scripts/ci.sh`, the bootstrap dry runs |
| `plan` (PR) | matrix `gcp-ops` × staging / production with `GCP_OPS_<ENV>_PLAN_SA`, `-lock=false`, one sticky comment each |
| `apply-ops-staging` (main) | Only while the repository variable `GCP_OPS_APPLY` is `true` (the switch below). Environment `staging`, `tf-ops-deploy`: mirror the `images.json` pins (skopeo, `--all --preserve-digests`, digest re-checked), then `terraform apply` |
| `approve-ops-production` | Only while `GCP_OPS_APPLY` is `true`. `approve-production.yml`, its own `track: gcp-ops`, only after a staging apply |
| `apply-ops-production` | Only while `GCP_OPS_APPLY` is `true`. Environment `production`; refused unless the repository variable `GCP_OPS_PRODUCTION_APPLY_OK` is `true` (set by the owner after the cost yes); then the mirror into `academorix-ops`'s registry and `terraform apply` |
| `ops-apply-off` (main) | Only while `GCP_OPS_APPLY` is **not** `true`, in place of the three above: matrix staging / production, read-only `GCP_OPS_<ENV>_PLAN_SA`, `terraform plan -lock=false` into the job summary, under the line "gcp-ops apply is off: GCP_OPS_APPLY is not 'true' (the owner sets it after the cost yes; see docs/runbooks/gcp-infra.md)". Nothing is applied |
| `drift` (nightly) | matrix `gcp-ops` × staging / production, read-only; a difference opens the `infra-drift` issue |

**The apply switch (`GCP_OPS_APPLY`).** A first gcp-ops apply creates Cloud SQL, billed from that minute
(`gcp-ops-cost.md` §3 and §7: about $55 a month in staging, $251 in production with nothing serving); Memorystore
follows only when Chatwoot or Twenty serves (cost lever 2, §13.6). So a push to
`main` (or `workflow_dispatch` action=apply) applies gcp-ops only while the repository variable
`GCP_OPS_APPLY` is `true` (set it as exactly `true`; GitHub's `==` ignores case); unset or any other value, the three ops apply jobs show as skipped and
`ops-apply-off` plans instead and says why. The owner sets it right after the cost yes (§13.3 step 3); nobody
else sets it, and no agent sets or reads it through the API. Plan on pull requests and the nightly drift run
whatever it says, and the gcp-app jobs never look at it. Production keeps both of its own holds on top: the
approval (`approve-ops-production`) and `GCP_OPS_PRODUCTION_APPLY_OK`.

- **On:** GitHub → the repository → Settings → Secrets and variables → Actions → Variables → New repository
  variable, name `GCP_OPS_APPLY`, value `true` (or `gh variable set GCP_OPS_APPLY --body true`). The next push
  to `main` that touches `infra/gcp-*`, or `workflow_dispatch` action=apply, applies staging.
- **Off again:** delete the variable on the same page (or `gh variable delete GCP_OPS_APPLY`), or set it to
  anything but `true`. The next run plans only. An apply already running is not cancelled (never cut a
  half-done apply); what exists stays and is billed until a reviewed change removes it, and the nightly drift
  keeps checking it. Turning the switch off stops new applies, it does not delete anything.

Until an environment is bootstrapped (its `GCP_OPS_<ENV>_*` variables unset) or its tfvars lack a decision
(GlitchTip's `public_ingestion`), its plan, apply and drift steps are skipped with a notice.
`infra/gcp-ops/scripts/ci.sh ready <env>` prints why. Since the CTO's access rulings (27 Nov) both committed
tfvars carry every decision (`public_ingestion = true`, `chatwoot_public_access = false` with
`chatwoot_behind_cloudflare_access = false`, `twenty_public_access = false` with `twenty_setup_window =
true`), so a bootstrapped environment plans and
applies its data layer; nothing serves until `serve` names an app.

### 13.3 Owner checklist (about 15 minutes; staging first, then ops)

1. **Read the dry runs** (2 min): `infra/gcp-bootstrap.sh --root gcp-ops --env staging --dry-run` and the same
   with `--env production`. Nothing is changed.
2. **Staging** (4 min): `infra/gcp-bootstrap.sh --root gcp-ops --env staging`, answer `y`. Set the three
   `gh variable set GCP_OPS_STAGING_*` lines it prints and record them in Infisical. From now on a merge that
   touches `infra/gcp-*` plans staging (`ops-apply-off`) but applies nothing until step 3.
3. **Cost yes, then the apply switch** (1 min): give the cost yes (`gcp-ops-cost.md` §3 and §7; the first
   apply bills the platform whatever serves). Right after it, set the repository variable
   `GCP_OPS_APPLY=true`: GitHub → Settings → Secrets and variables → Actions → Variables → New repository
   variable (or `gh variable set GCP_OPS_APPLY --body true`). The next merge that touches `infra/gcp-*` (or
   `workflow_dispatch` action=apply) applies staging. To turn it off again: delete the variable there (or
   `gh variable delete GCP_OPS_APPLY`) or set any other value; the next run plans only, an apply already
   running finishes, and nothing is deleted (§13.2, "The apply switch").
4. **Create `academorix-ops`** (3 min): the two lines from step 0 (`gcloud projects create academorix-ops …`,
   `gcloud billing projects link …`) with the organization and billing account ids.
5. **Ops** (4 min), after the first staging ops apply is green: `infra/gcp-bootstrap.sh --root gcp-ops --env
   production`, answer `y`, set the three `GCP_OPS_PRODUCTION_*` variables, record them in Infisical.
6. **Values and yes** (2 min, when each app is to serve): the secret values in Infisical (GlitchTip secret key,
   Chatwoot `SECRET_KEY_BASE`, HMAC token and the three `chatwoot-ar-encryption-*`, Twenty `APP_SECRET` and
   `ENCRYPTION_KEY`, the Resend SMTP key); the cost yes per app (`gcp-ops-cost.md` §7); then
   `gh variable set GCP_OPS_PRODUCTION_APPLY_OK --body true` (production's own hold, on top of `GCP_OPS_APPLY`).
   DNS for `errors.`, `support.` and `crm.academorix.com` once each app serves and the domain step exists
   (`gcp-ops-cloudflare-access.md` §5: the root outputs only the `*.run.app` addresses today).
7. **Cloudflare Access** (CTO, 27 Nov; Idris through the Cloudflare API after the first ops apply, not in
   code; the exact bodies and DNS records in `gcp-ops-cloudflare-access.md`): GlitchTip's web UI with the
   ingest paths bypassed (`gcp-glitchtip.md` §2) before the first DSN; Chatwoot's whole host before
   `chatwoot_public_access = true` (`gcp-chatwoot.md` §2; the widget paths bypassed only when the widget is
   switched on); Twenty's whole host before `twenty_public_access = true` (`gcp-twenty.md` §2).
8. **Database ownership** (CTO ruling 4; production only, about 10 minutes): after the first production apply
   and before any `serve` entry, the SQL step in §13.5, its check, then `db_ownership_done = true`.

Rollback, drift and the hold work as for gcp-app (§9, §10, §5a); never apply, import or delete by hand.

### 13.4 Redis: AUTH off, TLS in production (CTO ruling 3, 27 Nov)

| | Production (`academorix-ops`) | Staging |
| --- | --- | --- |
| AUTH | off | off |
| In-transit encryption (`redis_transit_encryption_mode`) | `SERVER_AUTHENTICATION`: TLS on port 6378, server certificate from the instance's own CA | `DISABLED` (fake data only; the ruling allows it) |
| URL the apps get | `rediss://<host>:6378/<index>` | `redis://<host>:6379/<index>` |
| CA | the instance's `server_ca_certs` (`local.redis` in `main.tf`), every CA listed, joined into `REDIS_CA_PEM` (a plain env value: a CA certificate is public) | none |

- **Why AUTH stays off.** An AUTH string is a secret value: Terraform would hold it in state and would have to
  write it into Secret Manager, against "names only". The private network is the boundary (private services
  access; the only clients are the ops Cloud Run services on `academorix-ops-run`).
- **How the apps trust the CA.** Chatwoot v4.19.1 verifies the Redis peer unless `REDIS_OPENSSL_VERIFY_MODE=none`
  (never set) against OpenSSL's default store, which reads `SSL_CERT_FILE`: a start-up shim copies the image's
  system bundle (Resend and webhooks still need it), adds the Redis CA and runs the image's entrypoint. Twenty
  v2.57.1 opens `rediss://` with ioredis and Node's default checks; the shim writes the CA to a file and sets
  `NODE_EXTRA_CA_CERTS`. Neither app turns certificate checks off (tests refuse `VERIFY_NONE`,
  `REDIS_OPENSSL_VERIFY_MODE`, `NODE_TLS_REJECT_UNAUTHORIZED`, `rejectUnauthorized`). The certificate is
  checked against the instance's IP, as Google's own client sample does.
- **Fixed at creation.** Memorystore sets in-transit encryption only when the instance is created; a change
  replaces it, which `deletion_protection` refuses in production. `variables.tf` refuses production without
  TLS, so the apply that first serves Chatwoot or Twenty there creates it with TLS (cost lever 2: no Redis
  before). Staging has no deletion protection on Redis: it is created and deleted with its checks (§13.6).
- **CA rotation.** A CA is valid 10 years; five years in, Memorystore lists a new CA beside the old one. The
  next apply (or the nightly drift, which then shows a difference) passes both, and a new revision trusts both.
  The server certificate itself rotates every 180 days with a few seconds' reconnect; both apps reconnect.
- **Cost.** TLS adds no charge (`docs/runbooks/gcp-ops-cost.md`), only some CPU per connection.
- **Check on production after the first serve** (staging has no TLS, so this is the first place the path
  runs): the Chatwoot web and worker logs show no `SSL_connect` or `certificate verify failed`, an agent's
  dashboard updates live (Action Cable over Redis), a Sidekiq job runs (a test mail); Twenty's `/healthz`
  answers and a workflow run completes (BullMQ). If the CTO wants the path tried first, staging can be set to
  `SERVER_AUTHENTICATION` before its first apply (no extra cost); after that it needs a new instance.

### 13.5 Database ownership before production serves (CTO ruling 4, 27 Nov)

`cloudsqlsuperuser` is for **staging only**. In production (`academorix-ops`) the apps' IAM database users are
created with no role (`database_roles = []` in `app-base`), and **production must not serve any app until
the step below is done and checked**. Terraform holds the order: `db_ownership_done` defaults to `false`, and
the root refuses any `serve` entry in production while it is `false` (a validation in `variables.tf`).

Order: (1) the first production apply with `serve = {}` creates the instance, the three databases and the
three IAM users; (2) the owner sets a password for the built-in `postgres` user in the console (Cloud SQL →
`academorix-ops` → Users; kept in the owner's password manager, never in Infisical, the repository or chat);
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
GRANT "academorix-glitchtip@academorix-ops.iam" TO postgres;
ALTER DATABASE glitchtip OWNER TO "academorix-glitchtip@academorix-ops.iam";
REVOKE "academorix-glitchtip@academorix-ops.iam" FROM postgres;

GRANT "academorix-chatwoot@academorix-ops.iam" TO postgres;
ALTER DATABASE chatwoot OWNER TO "academorix-chatwoot@academorix-ops.iam";
REVOKE "academorix-chatwoot@academorix-ops.iam" FROM postgres;

GRANT "academorix-twenty@academorix-ops.iam" TO postgres;
ALTER DATABASE twenty OWNER TO "academorix-twenty@academorix-ops.iam";
REVOKE "academorix-twenty@academorix-ops.iam" FROM postgres;

-- No app user is in cloudsqlsuperuser (Terraform never grants it in production; this makes sure).
REVOKE cloudsqlsuperuser FROM "academorix-glitchtip@academorix-ops.iam";
REVOKE cloudsqlsuperuser FROM "academorix-chatwoot@academorix-ops.iam";
REVOKE cloudsqlsuperuser FROM "academorix-twenty@academorix-ops.iam";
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
GRANT CONNECT, CREATE, TEMPORARY ON DATABASE chatwoot TO "academorix-chatwoot@academorix-ops.iam";
GRANT ALL ON SCHEMA public TO "academorix-chatwoot@academorix-ops.iam";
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
for that database before the app serves again. Staging is not touched: its users keep `cloudsqlsuperuser`
and make all of this themselves.

### 13.6 Cost levers: staging serves only while it is checked (CTO, 27 Nov)

Three cost levers are **DECIDED** (CTO, 27 Nov); the money is in `gcp-ops-cost.md` §7 and §8.

| Lever | Staging | Production |
| --- | --- | --- |
| 1. Auth Proxy sidecar size (`cloud_sql_proxy_cpu` / `cloud_sql_proxy_memory`, no default) | `"0.25"` / `"256Mi"` | `"1"` / `"256Mi"`; a quarter vCPU only in a later pull request, after staging has proved it for a week |
| 2. Memorystore only while `serve` names `chatwoot` or `twenty` (`local.redis_needed`) | created for a Chatwoot or Twenty check, deleted after it (no deletion protection) | created with the first of the two to serve, then kept (deletion protection on) |
| 3. Apps serve only while they are checked | `serve = {}` by default | `serve` names each app after the owner's yes, as before |

**To check an app on staging** (GlitchTip, Chatwoot or Twenty; `GCP_OPS_APPLY` must be `true`, §13.2):

1. **Turn it on.** In a pull request, set the app in `infra/gcp-ops/envs/staging.tfvars`, e.g.
   `serve = { chatwoot = true }`. The plan comment shows only that app's services (Chatwoot: web, worker pool,
   retention job and its scheduler; Twenty: server and worker pool; GlitchTip: one service) and, for Chatwoot
   or Twenty, the Memorystore instance. Merge it; `apply-ops-staging` applies.
2. **Check it** (the app runbook's staging checks). Billing runs from the apply: about $0.09 an hour for
   GlitchTip, $0.19 for Chatwoot or Twenty, $0.05 for Redis (`gcp-ops-cost.md` §7).
3. **Turn it off.** In a second pull request, set `serve = {}` again (or remove the one app). The plan must show
   only deletes of that app's running services (and of Memorystore when neither Chatwoot nor Twenty still
   serves). Merge it; the apply removes them.

What stays when an app is turned off: its database and IAM database user on the shared Cloud SQL, its bucket
and its Secret Manager secrets (names and the values the owner set), all in `app-base`, which never depends on
`serve`. Cloud SQL keeps its deletion protection whatever serves. What goes: the running services, worker pools,
the Chatwoot retention job and scheduler, and (lever 2) Memorystore with whatever Sidekiq or BullMQ jobs were
queued in it: let the queues drain before turning Chatwoot or Twenty off (fake data only on staging). Staging's
services, worker pools and job carry no `deletion_protection` for this reason; production's keep it, so
turning an app off in production first needs a reviewed change to that line.

If a plan to turn an app off shows a delete of a database, a bucket, a secret or a database user, stop: that is
not this procedure, and the pull request is not merged.
