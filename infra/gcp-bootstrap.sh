#!/usr/bin/env bash
# gcp-bootstrap.sh: the owner's ONE-TIME set-up of a Google Cloud project for one Terraform root in CI
# (ACA-2103; root gcp-ops: ACA-2121, ACA-2119, ACA-2122). About 15 minutes per project and root.
# Agents never run it; CI runs it only with --dry-run. Runbook: docs/runbooks/gcp-infra.md §3 (gcp-app)
# and §13 (gcp-ops).
#
#   infra/gcp-bootstrap.sh --env staging    [--care-files-bucket <bucket>] [--dry-run]
#   infra/gcp-bootstrap.sh --env production [--care-files-bucket <bucket>] [--dry-run]
#   infra/gcp-bootstrap.sh --root gcp-ops --env staging    [--dry-run]
#   infra/gcp-bootstrap.sh --root gcp-ops --env production [--dry-run]
#   (--project / --region override the environment's defaults; --root gcp-app is the default.)
#
# Projects: gcp-app    staging academorix-staging (europe-west1), production academorix-prod (me-central1)
#           gcp-ops    staging academorix-staging (europe-west1), production academorix-ops  (me-central1),
#                      the ops tools' OWN project, which the owner creates by hand (step 0, printed only)
#
# What it makes, in the project, idempotently (an existing item is left as it is):
#   0. gcp-ops production: nothing. It prints the owner's project creation and billing link, and stops
#      (outside a dry run) if the project does not exist yet. This script never creates a project.
#   1. APIs of the root (gcp-app: run, artifactregistry, iam, iamcredentials, sts, storage,
#      cloudresourcemanager; gcp-ops adds sqladmin, redis, secretmanager, compute, servicenetworking and
#      cloudscheduler. Cloud Run reaches the private network by Direct VPC egress: no vpcaccess connector).
#   2. Terraform state bucket <project>-tfstate in the project's region: versioned, uniform
#      access, public access prevention enforced (staging: the bucket gcp-app made, prefix gcp-ops/).
#   3. Workload Identity Federation: pool "github", provider "academorix-legacy" (GitHub OIDC),
#      attribute condition = this repository only; attribute.gate = "apply-<environment>" only for
#      a job of infra-gcp.yml on main with that GitHub Environment, otherwise "plan".
#   4. Two CI service accounts per root, no keys:
#        gcp-app: tf-plan@ / tf-deploy@        gcp-ops: tf-ops-plan@ / tf-ops-deploy@
#      plan = pull requests and the nightly drift check (read-only, any ref of the repo);
#      deploy = apply (attribute.gate = apply-<environment> only). gcp-ops has its own pair, so the
#      scanner's deploy identity in academorix-staging gains nothing from the ops root and the other way round.
#   5. The root's own identities, image repositories and narrow grants (below).
#   6. Prints the repository VARIABLES to set (not secrets).
#
# gcp-app grants (all as narrow as the APIs allow; docs/runbooks/gcp-infra.md §3 explains each):
#   tf-deploy: roles/run.admin with an IAM condition = the academorix-scan service only;
#              custom role academorixRunCreate (run.services.create, run.operations.get) on the
#              project, because creating a service is checked before the service exists;
#              roles/iam.serviceAccountUser on academorix-scan@ only;
#              roles/artifactregistry.writer on the academorix-scan repository only;
#              custom role academorixBucketIamAdmin (get/set bucket IAM policy) on the care-files
#              bucket only; roles/storage.objectAdmin on the state bucket only.
#   tf-plan:   roles/run.viewer with the same condition; roles/iam.serviceAccountViewer on
#              academorix-scan@; custom role academorixBucketIamView on the care-files bucket;
#              roles/storage.objectViewer on the state bucket. Plans run with -lock=false.
#
# gcp-ops grants (docs/runbooks/gcp-infra.md §13 explains each):
#   runtime:   academorix-{glitchtip,chatwoot,twenty}@ get roles/cloudsql.client and
#              roles/cloudsql.instanceUser on the academorix-ops instance only (IAM condition).
#   tf-ops-deploy: by IAM condition on the resource name, only the ops apps' resources:
#              roles/cloudsql.admin on the academorix-ops instance; roles/run.admin on the
#              academorix-{glitchtip,chatwoot,twenty}* services, worker pools and jobs; custom
#              academorixOpsSecretNames (secret metadata and IAM, NEVER a value: no versions.add, no
#              versions.access) on the secrets glitchtip-*, chatwoot-*, twenty-*, ops-*; custom
#              academorixOpsBucketAdmin on the buckets <project>-{glitchtip,chatwoot,twenty}-*;
#              roles/storage.objectAdmin on the state bucket's gcp-ops/ prefix only.
#              Unconditioned: custom academorixOpsCreate (the create permissions, checked before the
#              resource has a name to match) and, because Memorystore, Cloud Scheduler and VPC networks
#              do not take resource-name conditions, roles/redis.admin, roles/cloudscheduler.admin,
#              roles/compute.networkAdmin and roles/servicenetworking.networksAdmin on the project.
#              In academorix-ops the project is the boundary (it holds the ops tools only); in
#              academorix-staging those four reach the whole staging project (fake data only; §13).
#              roles/iam.serviceAccountUser on the three runtime accounts only;
#              roles/artifactregistry.writer on the four ops repositories only (the image mirror).
#   tf-ops-plan: the matching read-only roles under the same conditions; roles/storage.objectViewer on
#              the state bucket's gcp-ops/ prefix. Plans run with -lock=false.
set -euo pipefail

REPO="academorix/academorix-legacy"
WORKFLOW="${REPO}/.github/workflows/infra-gcp.yml@refs/heads/main"
POOL="github"
PROVIDER="academorix-legacy"
ROOT="gcp-app"
ENV_NAME=""
PROJECT=""
REGION=""
CARE_BUCKET=""
DRY_RUN=0

usage() { sed -n '2,11p' "$0"; exit 2; }
while [ $# -gt 0 ]; do
  case "$1" in
    --env) ENV_NAME="${2:-}"; shift 2 ;;
    --project) PROJECT="${2:-}"; shift 2 ;;
    --region) REGION="${2:-}"; shift 2 ;;
    --root) ROOT="${2:-}"; shift 2 ;;
    --care-files-bucket) CARE_BUCKET="${2:-}"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h | --help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done

case "$ROOT" in
  gcp-app) PROD_PROJECT="academorix-prod" ;;
  gcp-ops) PROD_PROJECT="academorix-ops" ;;
  *) echo "--root must be gcp-app or gcp-ops" >&2; exit 2 ;;
esac
case "$ENV_NAME" in
  staging) PROJECT="${PROJECT:-academorix-staging}"; REGION="${REGION:-europe-west1}" ;;
  production) PROJECT="${PROJECT:-$PROD_PROJECT}"; REGION="${REGION:-me-central1}" ;;
  *) echo "--env must be staging or production" >&2; usage ;;
esac
if [ "$ROOT" = gcp-ops ]; then
  # CTO ruling 1 (27 Nov): the ops tools never share a project with the children's data.
  [ "$PROJECT" != academorix-prod ] || { echo "gcp-ops never goes into academorix-prod (its own project: academorix-ops)" >&2; exit 2; }
  [ -z "$CARE_BUCKET" ] || { echo "--care-files-bucket belongs to --root gcp-app only" >&2; exit 2; }
fi

STATE_BUCKET="${PROJECT}-tfstate"
ENV_UPPER="$(printf '%s' "$ENV_NAME" | tr '[:lower:]' '[:upper:]')"
if [ "$ROOT" = gcp-app ]; then
  PLAN_NAME="tf-plan"
  DEPLOY_NAME="tf-deploy"
  VAR_PREFIX="GCP_${ENV_UPPER}"
  APIS=(run.googleapis.com artifactregistry.googleapis.com iam.googleapis.com
    iamcredentials.googleapis.com sts.googleapis.com storage.googleapis.com
    cloudresourcemanager.googleapis.com)
else
  PLAN_NAME="tf-ops-plan"
  DEPLOY_NAME="tf-ops-deploy"
  VAR_PREFIX="GCP_OPS_${ENV_UPPER}"
  APIS=(run.googleapis.com sqladmin.googleapis.com redis.googleapis.com secretmanager.googleapis.com
    artifactregistry.googleapis.com compute.googleapis.com servicenetworking.googleapis.com
    cloudscheduler.googleapis.com iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com
    storage.googleapis.com cloudresourcemanager.googleapis.com)
fi
PLAN_SA="${PLAN_NAME}@${PROJECT}.iam.gserviceaccount.com"
DEPLOY_SA="${DEPLOY_NAME}@${PROJECT}.iam.gserviceaccount.com"

# Print every command; run it unless --dry-run.
run() {
  printf '+ %s\n' "$*"
  if [ "$DRY_RUN" -eq 0 ]; then "$@"; fi
}
# IAM is eventually consistent: for a short while after a create, Google can answer that a new service
# account "does not exist". wait_for_sa polls until the account answers (every 3 s, up to 60 s); bind runs
# an add-iam-policy-binding and retries it ONCE after 10 s when the error says "does not exist".
# A dry run prints both and runs nothing (no gcloud, no sleep).
wait_for_sa() { # email
  printf '+ wait for %s: gcloud iam service-accounts describe %s %s (every 3 s, up to 60 s)\n' "$1" "$1" "${G[*]}"
  [ "$DRY_RUN" -eq 0 ] || return 0
  local _
  for _ in $(seq 1 20); do
    if gcloud iam service-accounts describe "$1" "${G[@]}" >/dev/null 2>&1; then return 0; fi
    sleep 3
  done
  echo "service account $1 is still not visible after 60 s (IAM propagation): wait a minute and run" >&2
  echo "this script again with the same arguments (it is idempotent)." >&2
  exit 1
}
bind() { # an add-iam-policy-binding command
  printf '+ %s\n' "$*"
  [ "$DRY_RUN" -eq 0 ] || return 0
  local errf
  errf="$(mktemp)"
  if "$@" 2>"$errf"; then
    rm -f "$errf"
    return 0
  fi
  if grep -qi "does not exist" "$errf"; then
    cat "$errf" >&2
    rm -f "$errf"
    echo "   (not visible yet: IAM propagation) retrying once in 10 s" >&2
    sleep 10
    "$@"
    return
  fi
  cat "$errf" >&2
  rm -f "$errf"
  return 1
}
# Cloud Run resource names for an IAM condition. Google's attribute reference
# (cloud.google.com/iam/docs/conditions-resource-attributes) does not list Cloud Run, so its name format
# (project id or project number) is not documented: every prefix is matched in both forms, one
# startsWith() clause per prefix. IAM conditions have no contains() or matches() on resource.name, and
# at most 12 logic operators per expression (cloud.google.com/iam/quotas), so each form is its own binding.
run_names() { # project-ref prefix... -> 'resource.name.startsWith(...) || ...'
  local ref="$1" e="" p
  shift
  for p in "$@"; do
    e="${e:+${e} || }resource.name.startsWith(\"projects/${ref}/locations/${REGION}/${p}\")"
  done
  printf '%s' "$e"
}
# Google's docs also say a resource.name clause is never read as granting access on a service that does
# not provide resource attributes, and Cloud Run is not on that list: the first CI apply is the proof.
run_names_warning() {
  echo "!! Cloud Run is not in Google's list of services that provide resource.name to IAM conditions: if the"
  echo "   first CI plan or apply gets PERMISSION_DENIED on a run.* permission for these names, the Cloud Run"
  echo "   scope needs a ruling (runbook §3 / §13); do not widen run.admin by hand."
}
# True when a describe succeeds (an existing item is left alone). In a dry run: "missing".
exists() {
  [ "$DRY_RUN" -eq 0 ] || return 1
  "$@" >/dev/null 2>&1
}

if [ "$ROOT" = gcp-ops ] && [ "$ENV_NAME" = production ]; then
  echo "## 0. Project ${PROJECT} (OWNER, by hand, once; this script never creates a project)"
  echo "   gcloud projects create ${PROJECT} --name='Academorix ops' --organization=<ORGANIZATION_ID>"
  echo "   gcloud billing projects link ${PROJECT} --billing-account=<BILLING_ACCOUNT_ID>"
  echo "   Then run this script again without --dry-run."
fi

if [ "$DRY_RUN" -eq 0 ]; then
  command -v gcloud >/dev/null || { echo "gcloud is not installed" >&2; exit 1; }
  echo "Root ${ROOT}: project ${PROJECT} (${ENV_NAME}), region ${REGION}. Signed in as: $(gcloud config get-value account 2>/dev/null)"
  read -r -p "Continue? [y/N] " yn
  [ "$yn" = "y" ] || exit 1
  PROJECT_NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')" || {
    echo "project ${PROJECT} not found or not readable: create it first (step 0 above)" >&2
    exit 1
  }
else
  echo "# DRY RUN (root ${ROOT}, ${ENV_NAME}): nothing is changed; the commands are printed only."
  PROJECT_NUMBER="<PROJECT_NUMBER>"
fi
G=(--project "$PROJECT" --quiet)
POOL_ID="projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}"

echo "## 1. APIs (${ROOT})"
run gcloud services enable "${APIS[@]}" "${G[@]}"

echo "## 2. Terraform state bucket gs://${STATE_BUCKET} (versioned, ${REGION})"
if ! exists gcloud storage buckets describe "gs://${STATE_BUCKET}" "${G[@]}"; then
  run gcloud storage buckets create "gs://${STATE_BUCKET}" --location="$REGION" \
    --uniform-bucket-level-access --public-access-prevention "${G[@]}"
fi
run gcloud storage buckets update "gs://${STATE_BUCKET}" --versioning "${G[@]}"

echo "## 3. Workload Identity Federation (GitHub OIDC, ${REPO} only)"
if ! exists gcloud iam workload-identity-pools describe "$POOL" --location=global "${G[@]}"; then
  run gcloud iam workload-identity-pools create "$POOL" --location=global \
    --display-name="GitHub Actions" "${G[@]}"
fi
# attribute.gate: "apply-<environment>" only for a job of infra-gcp.yml on main that runs in a
# GitHub Environment; everything else in the repository is "plan". The pool refuses any other
# repository outright (attribute condition).
GATE='(assertion.ref == "refs/heads/main" && assertion.job_workflow_ref == "'"${WORKFLOW}"'" && has(assertion.environment)) ? "apply-" + assertion.environment : "plan"'
MAPPING="^;^google.subject=assertion.sub;attribute.repository=assertion.repository;attribute.gate=${GATE}"
CONDITION="assertion.repository == \"${REPO}\" && assertion.repository_owner == \"academorix\""
if exists gcloud iam workload-identity-pools providers describe "$PROVIDER" --workload-identity-pool="$POOL" --location=global "${G[@]}"; then
  run gcloud iam workload-identity-pools providers update-oidc "$PROVIDER" --workload-identity-pool="$POOL" \
    --location=global --attribute-mapping="$MAPPING" --attribute-condition="$CONDITION" "${G[@]}"
else
  run gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --workload-identity-pool="$POOL" \
    --location=global --issuer-uri="https://token.actions.githubusercontent.com" \
    --attribute-mapping="$MAPPING" --attribute-condition="$CONDITION" "${G[@]}"
fi

echo "## 4. CI service accounts (no keys): ${PLAN_NAME}, ${DEPLOY_NAME}"
echo "# Every add-iam-policy-binding below is retried once after 10 s when Google answers \"does not exist\" (IAM propagation)."
for sa in "$PLAN_NAME" "$DEPLOY_NAME"; do
  if ! exists gcloud iam service-accounts describe "${sa}@${PROJECT}.iam.gserviceaccount.com" "${G[@]}"; then
    run gcloud iam service-accounts create "$sa" --display-name="Terraform ${sa##*-} (infra-gcp.yml, ${ROOT})" "${G[@]}"
    wait_for_sa "${sa}@${PROJECT}.iam.gserviceaccount.com"
  fi
done
bind gcloud iam service-accounts add-iam-policy-binding "$PLAN_SA" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/${POOL_ID}/attribute.repository/${REPO}" "${G[@]}"
bind gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/${POOL_ID}/attribute.gate/apply-${ENV_NAME}" "${G[@]}"
if [ "$ROOT" = gcp-app ]; then
  bind gcloud storage buckets add-iam-policy-binding "gs://${STATE_BUCKET}" \
    --member="serviceAccount:${DEPLOY_SA}" --role=roles/storage.objectAdmin "${G[@]}"
  bind gcloud storage buckets add-iam-policy-binding "gs://${STATE_BUCKET}" \
    --member="serviceAccount:${PLAN_SA}" --role=roles/storage.objectViewer "${G[@]}"
else
  # The ops identities read and write the gcp-ops/ prefix only (staging shares the bucket with gcp-app).
  # The bucket itself matches too: listing objects is checked on the bucket (names only, no content).
  STATE_ONLY="expression=resource.name == \"projects/_/buckets/${STATE_BUCKET}\" || resource.name.startsWith(\"projects/_/buckets/${STATE_BUCKET}/objects/gcp-ops/\"),title=gcp-ops state only"
  bind gcloud storage buckets add-iam-policy-binding "gs://${STATE_BUCKET}" \
    --member="serviceAccount:${DEPLOY_SA}" --role=roles/storage.objectAdmin --condition="$STATE_ONLY" "${G[@]}"
  bind gcloud storage buckets add-iam-policy-binding "gs://${STATE_BUCKET}" \
    --member="serviceAccount:${PLAN_SA}" --role=roles/storage.objectViewer --condition="$STATE_ONLY" "${G[@]}"
fi

# Custom roles (created once; an update keeps them exact).
role() { # id title permissions
  if exists gcloud iam roles describe "$1" "${G[@]}"; then
    run gcloud iam roles update "$1" --title="$2" --permissions="$3" "${G[@]}"
  else
    run gcloud iam roles create "$1" --title="$2" --permissions="$3" --stage=GA "${G[@]}"
  fi
}
project_grant() { # member role condition ("None" = unconditioned)
  bind gcloud projects add-iam-policy-binding "$PROJECT" --member="$1" --role="$2" --condition="$3" --quiet
}

app_root() {
  local SCAN_SA="academorix-scan@${PROJECT}.iam.gserviceaccount.com"
  local AR_REPO="academorix-scan"
  local SCAN_SERVICE="academorix-scan"
  echo "## 5. ${ROOT}: scanner identity, image repository, narrow grants"
  if ! exists gcloud iam service-accounts describe "$SCAN_SA" "${G[@]}"; then
    run gcloud iam service-accounts create academorix-scan \
      --display-name="academorix-scan runtime (reads the care-files bucket only)" "${G[@]}"
    wait_for_sa "$SCAN_SA"
  fi
  if ! exists gcloud artifacts repositories describe "$AR_REPO" --location="$REGION" "${G[@]}"; then
    run gcloud artifacts repositories create "$AR_REPO" --repository-format=docker --location="$REGION" \
      --immutable-tags --description="academorix-scan images (built by infra-gcp.yml)" "${G[@]}"
  fi
  POLICY_FILE="$(mktemp)"
  trap 'rm -f "$POLICY_FILE"' EXIT
  printf '%s\n' '[{"name":"keep-recent","action":{"type":"Keep"},"mostRecentVersions":{"keepCount":10}},' \
    '{"name":"delete-old","action":{"type":"Delete"},"condition":{"olderThan":"2592000s"}}]' > "$POLICY_FILE"
  run gcloud artifacts repositories set-cleanup-policies "$AR_REPO" --location="$REGION" \
    --policy="$POLICY_FILE" --no-dry-run "${G[@]}"

  role academorixRunCreate "Create the academorix-scan Cloud Run service" "run.services.create,run.operations.get"
  role academorixBucketIamAdmin "Read and set one bucket's IAM policy" "storage.buckets.get,storage.buckets.getIamPolicy,storage.buckets.setIamPolicy"
  role academorixBucketIamView "Read one bucket's IAM policy" "storage.buckets.get,storage.buckets.getIamPolicy"

  # The service and everything under it (revisions), by full name in both name forms (run_names).
  # 4 clauses, 3 logic operators: one binding per role is enough.
  local SCAN_NAMES="" ref
  for ref in "$PROJECT" "$PROJECT_NUMBER"; do
    SCAN_NAMES="${SCAN_NAMES:+${SCAN_NAMES} || }resource.name == \"projects/${ref}/locations/${REGION}/services/${SCAN_SERVICE}\" || $(run_names "$ref" "services/${SCAN_SERVICE}/")"
  done
  local SCAN_ONLY="expression=${SCAN_NAMES},title=academorix-scan only"
  run_names_warning
  project_grant "serviceAccount:${DEPLOY_SA}" roles/run.admin "$SCAN_ONLY"
  project_grant "serviceAccount:${DEPLOY_SA}" "projects/${PROJECT}/roles/academorixRunCreate" None
  project_grant "serviceAccount:${PLAN_SA}" roles/run.viewer "$SCAN_ONLY"
  bind gcloud iam service-accounts add-iam-policy-binding "$SCAN_SA" \
    --member="serviceAccount:${DEPLOY_SA}" --role=roles/iam.serviceAccountUser "${G[@]}"
  bind gcloud iam service-accounts add-iam-policy-binding "$SCAN_SA" \
    --member="serviceAccount:${PLAN_SA}" --role=roles/iam.serviceAccountViewer "${G[@]}"
  bind gcloud artifacts repositories add-iam-policy-binding "$AR_REPO" --location="$REGION" \
    --member="serviceAccount:${DEPLOY_SA}" --role=roles/artifactregistry.writer "${G[@]}"

  if [ -n "$CARE_BUCKET" ]; then
    bind gcloud storage buckets add-iam-policy-binding "gs://${CARE_BUCKET}" \
      --member="serviceAccount:${DEPLOY_SA}" --role="projects/${PROJECT}/roles/academorixBucketIamAdmin" "${G[@]}"
    bind gcloud storage buckets add-iam-policy-binding "gs://${CARE_BUCKET}" \
      --member="serviceAccount:${PLAN_SA}" --role="projects/${PROJECT}/roles/academorixBucketIamView" "${G[@]}"
  else
    echo "!! --care-files-bucket not given: the two care-files bucket grants are NOT made."
    echo "   Run again with --care-files-bucket <name> once the bucket name is read (runbook §4)."
  fi
}

ops_root() {
  # Names the Terraform root uses (infra/gcp-ops): keep in step with it (ci/scripts/gcp-ops-*.test.mjs).
  local APPS=(glitchtip chatwoot twenty)
  local AR_REPOS=(academorix-glitchtip academorix-chatwoot academorix-twenty academorix-ops-shared)
  local SQL="projects/${PROJECT}/instances/academorix-ops"
  local SQL_ONLY="expression=resource.name == \"${SQL}\" || resource.name.startsWith(\"${SQL}/\"),title=academorix-ops Cloud SQL only"
  # Cloud Run: services, worker pools and jobs named academorix-<app>* (Terraform: academorix-glitchtip,
  # academorix-chatwoot, -chatwoot-worker, -chatwoot-retention, academorix-twenty, -twenty-worker). A prefix
  # covers what lives under each name too (revisions; a job's executions and tasks). 9 clauses (8 logic
  # operators) per name form, so the project-id and the project-number forms are two bindings per role.
  local RUN_PREFIXES=() kind app
  for kind in services workerPools jobs; do
    for app in "${APPS[@]}"; do RUN_PREFIXES+=("${kind}/academorix-${app}"); done
  done
  local RUN_BY_ID RUN_BY_NUMBER
  RUN_BY_ID="expression=$(run_names "$PROJECT" "${RUN_PREFIXES[@]}"),title=ops Cloud Run by project id"
  RUN_BY_NUMBER="expression=$(run_names "$PROJECT_NUMBER" "${RUN_PREFIXES[@]}"),title=ops Cloud Run by project number"
  local S="projects/${PROJECT_NUMBER}/secrets"
  local SECRETS_ONLY="expression=resource.name.startsWith(\"${S}/glitchtip-\") || resource.name.startsWith(\"${S}/chatwoot-\") || resource.name.startsWith(\"${S}/twenty-\") || resource.name.startsWith(\"${S}/ops-\"),title=ops secrets only"
  local B="projects/_/buckets/${PROJECT}"
  local BUCKETS_ONLY="expression=resource.name.startsWith(\"${B}-glitchtip-\") || resource.name.startsWith(\"${B}-chatwoot-\") || resource.name.startsWith(\"${B}-twenty-\"),title=ops app buckets only"

  echo "## 5. ${ROOT}: runtime identities, image repositories, narrow grants"
  for app in "${APPS[@]}"; do
    local sa="academorix-${app}@${PROJECT}.iam.gserviceaccount.com"
    if ! exists gcloud iam service-accounts describe "$sa" "${G[@]}"; then
      run gcloud iam service-accounts create "academorix-${app}" \
        --display-name="academorix-${app} runtime (its own database, bucket and secrets)" "${G[@]}"
      wait_for_sa "$sa"
    fi
    # The Cloud SQL Auth Proxy sidecar: connect to, and sign in as itself on, the ops instance only.
    project_grant "serviceAccount:${sa}" roles/cloudsql.client "$SQL_ONLY"
    project_grant "serviceAccount:${sa}" roles/cloudsql.instanceUser "$SQL_ONLY"
    bind gcloud iam service-accounts add-iam-policy-binding "$sa" \
      --member="serviceAccount:${DEPLOY_SA}" --role=roles/iam.serviceAccountUser "${G[@]}"
    bind gcloud iam service-accounts add-iam-policy-binding "$sa" \
      --member="serviceAccount:${PLAN_SA}" --role=roles/iam.serviceAccountViewer "${G[@]}"
  done

  # The mirror's targets (infra/gcp-ops/images.json): immutable tags and NO cleanup policy, so every
  # pinned digest stays deployable for a rollback. Only tf-ops-deploy writes (the CI mirror step).
  for repo in "${AR_REPOS[@]}"; do
    if ! exists gcloud artifacts repositories describe "$repo" --location="$REGION" "${G[@]}"; then
      run gcloud artifacts repositories create "$repo" --repository-format=docker --location="$REGION" \
        --immutable-tags --description="${repo}: upstream images mirrored by digest (infra/gcp-ops/images.json)" "${G[@]}"
    fi
    bind gcloud artifacts repositories add-iam-policy-binding "$repo" --location="$REGION" \
      --member="serviceAccount:${DEPLOY_SA}" --role=roles/artifactregistry.writer "${G[@]}"
  done

  role academorixOpsCreate "Create the gcp-ops resources (checked before they have a name)" \
    "run.services.create,run.workerpools.create,run.jobs.create,run.operations.get,cloudsql.instances.create,secretmanager.secrets.create,storage.buckets.create"
  role academorixOpsSecretNames "Ops secrets: metadata and IAM only, never a value" \
    "secretmanager.secrets.get,secretmanager.secrets.update,secretmanager.secrets.delete,secretmanager.secrets.getIamPolicy,secretmanager.secrets.setIamPolicy"
  role academorixOpsSecretView "Ops secrets: read metadata and IAM only, never a value" \
    "secretmanager.secrets.get,secretmanager.secrets.getIamPolicy"
  role academorixOpsBucketAdmin "Ops app buckets: settings and IAM, no object access" \
    "storage.buckets.get,storage.buckets.update,storage.buckets.delete,storage.buckets.getIamPolicy,storage.buckets.setIamPolicy"
  role academorixOpsBucketView "Ops app buckets: read settings and IAM" \
    "storage.buckets.get,storage.buckets.getIamPolicy"
  role academorixOpsNetworkView "Read the private services connection" "servicenetworking.services.get"

  local D="serviceAccount:${DEPLOY_SA}"
  local P="serviceAccount:${PLAN_SA}"
  project_grant "$D" "projects/${PROJECT}/roles/academorixOpsCreate" None
  project_grant "$D" roles/cloudsql.admin "$SQL_ONLY"
  project_grant "$P" roles/cloudsql.viewer "$SQL_ONLY"
  project_grant "$D" roles/run.admin "$RUN_BY_ID"
  project_grant "$D" roles/run.admin "$RUN_BY_NUMBER"
  project_grant "$P" roles/run.viewer "$RUN_BY_ID"
  project_grant "$P" roles/run.viewer "$RUN_BY_NUMBER"
  run_names_warning
  project_grant "$D" "projects/${PROJECT}/roles/academorixOpsSecretNames" "$SECRETS_ONLY"
  project_grant "$P" "projects/${PROJECT}/roles/academorixOpsSecretView" "$SECRETS_ONLY"
  project_grant "$D" "projects/${PROJECT}/roles/academorixOpsBucketAdmin" "$BUCKETS_ONLY"
  project_grant "$P" "projects/${PROJECT}/roles/academorixOpsBucketView" "$BUCKETS_ONLY"
  # Memorystore, Cloud Scheduler and VPC networks take no resource-name condition: project-wide.
  project_grant "$D" roles/redis.admin None
  project_grant "$P" roles/redis.viewer None
  project_grant "$D" roles/cloudscheduler.admin None
  project_grant "$P" roles/cloudscheduler.viewer None
  project_grant "$D" roles/compute.networkAdmin None
  project_grant "$P" roles/compute.networkViewer None
  project_grant "$D" roles/servicenetworking.networksAdmin None
  project_grant "$P" "projects/${PROJECT}/roles/academorixOpsNetworkView" None
  if [ "$PROJECT" != academorix-ops ]; then
    echo "!! ${PROJECT} is shared with gcp-app and Encore: ${DEPLOY_NAME} can change ANY Memorystore instance,"
    echo "   Cloud Scheduler job and VPC network in it (fake data only; runbook §13). academorix-ops holds the ops tools only."
  fi
}

if [ "$ROOT" = gcp-app ]; then app_root; else ops_root; fi

echo
echo "## 6. GitHub REPOSITORY VARIABLES (not secrets; runbook §3 / §13): record them in Infisical, then set:"
echo "gh variable set ${VAR_PREFIX}_WIF_PROVIDER --repo ${REPO} --body '${POOL_ID}/providers/${PROVIDER}'"
echo "gh variable set ${VAR_PREFIX}_DEPLOY_SA --repo ${REPO} --body '${DEPLOY_SA}'"
echo "gh variable set ${VAR_PREFIX}_PLAN_SA --repo ${REPO} --body '${PLAN_SA}'"
