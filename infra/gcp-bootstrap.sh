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
for sa in "$PLAN_NAME" "$DEPLOY_NAME"; do
  if ! exists gcloud iam service-accounts describe "${sa}@${PROJECT}.iam.gserviceaccount.com" "${G[@]}"; then
    run gcloud iam service-accounts create "$sa" --display-name="Terraform ${sa##*-} (infra-gcp.yml, ${ROOT})" "${G[@]}"
  fi
done
run gcloud iam service-accounts add-iam-policy-binding "$PLAN_SA" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/${POOL_ID}/attribute.repository/${REPO}" "${G[@]}"
run gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/${POOL_ID}/attribute.gate/apply-${ENV_NAME}" "${G[@]}"
if [ "$ROOT" = gcp-app ]; then
  run gcloud storage buckets add-iam-policy-binding "gs://${STATE_BUCKET}" \
    --member="serviceAccount:${DEPLOY_SA}" --role=roles/storage.objectAdmin "${G[@]}"
  run gcloud storage buckets add-iam-policy-binding "gs://${STATE_BUCKET}" \
    --member="serviceAccount:${PLAN_SA}" --role=roles/storage.objectViewer "${G[@]}"
else
  # The ops identities read and write the gcp-ops/ prefix only (staging shares the bucket with gcp-app).
  # The bucket itself matches too: listing objects is checked on the bucket (names only, no content).
  STATE_ONLY="expression=resource.name == \"projects/_/buckets/${STATE_BUCKET}\" || resource.name.startsWith(\"projects/_/buckets/${STATE_BUCKET}/objects/gcp-ops/\"),title=gcp-ops state only"
  run gcloud storage buckets add-iam-policy-binding "gs://${STATE_BUCKET}" \
    --member="serviceAccount:${DEPLOY_SA}" --role=roles/storage.objectAdmin --condition="$STATE_ONLY" "${G[@]}"
  run gcloud storage buckets add-iam-policy-binding "gs://${STATE_BUCKET}" \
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
  run gcloud projects add-iam-policy-binding "$PROJECT" --member="$1" --role="$2" --condition="$3" --quiet
}

app_root() {
  local SCAN_SA="academorix-scan@${PROJECT}.iam.gserviceaccount.com"
  local AR_REPO="academorix-scan"
  local SCAN_SERVICE="academorix-scan"
  echo "## 5. ${ROOT}: scanner identity, image repository, narrow grants"
  if ! exists gcloud iam service-accounts describe "$SCAN_SA" "${G[@]}"; then
    run gcloud iam service-accounts create academorix-scan \
      --display-name="academorix-scan runtime (reads the care-files bucket only)" "${G[@]}"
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

  local SCAN_ONLY="expression=resource.name.endsWith(\"/services/${SCAN_SERVICE}\") || resource.name.contains(\"/services/${SCAN_SERVICE}/\"),title=academorix-scan only"
  project_grant "serviceAccount:${DEPLOY_SA}" roles/run.admin "$SCAN_ONLY"
  project_grant "serviceAccount:${DEPLOY_SA}" "projects/${PROJECT}/roles/academorixRunCreate" None
  project_grant "serviceAccount:${PLAN_SA}" roles/run.viewer "$SCAN_ONLY"
  run gcloud iam service-accounts add-iam-policy-binding "$SCAN_SA" \
    --member="serviceAccount:${DEPLOY_SA}" --role=roles/iam.serviceAccountUser "${G[@]}"
  run gcloud iam service-accounts add-iam-policy-binding "$SCAN_SA" \
    --member="serviceAccount:${PLAN_SA}" --role=roles/iam.serviceAccountViewer "${G[@]}"
  run gcloud artifacts repositories add-iam-policy-binding "$AR_REPO" --location="$REGION" \
    --member="serviceAccount:${DEPLOY_SA}" --role=roles/artifactregistry.writer "${G[@]}"

  if [ -n "$CARE_BUCKET" ]; then
    run gcloud storage buckets add-iam-policy-binding "gs://${CARE_BUCKET}" \
      --member="serviceAccount:${DEPLOY_SA}" --role="projects/${PROJECT}/roles/academorixBucketIamAdmin" "${G[@]}"
    run gcloud storage buckets add-iam-policy-binding "gs://${CARE_BUCKET}" \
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
  local RUN_ONLY="expression=resource.name.contains(\"/academorix-glitchtip\") || resource.name.contains(\"/academorix-chatwoot\") || resource.name.contains(\"/academorix-twenty\"),title=ops Cloud Run services jobs and worker pools only"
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
    fi
    # The Cloud SQL Auth Proxy sidecar: connect to, and sign in as itself on, the ops instance only.
    project_grant "serviceAccount:${sa}" roles/cloudsql.client "$SQL_ONLY"
    project_grant "serviceAccount:${sa}" roles/cloudsql.instanceUser "$SQL_ONLY"
    run gcloud iam service-accounts add-iam-policy-binding "$sa" \
      --member="serviceAccount:${DEPLOY_SA}" --role=roles/iam.serviceAccountUser "${G[@]}"
    run gcloud iam service-accounts add-iam-policy-binding "$sa" \
      --member="serviceAccount:${PLAN_SA}" --role=roles/iam.serviceAccountViewer "${G[@]}"
  done

  # The mirror's targets (infra/gcp-ops/images.json): immutable tags and NO cleanup policy, so every
  # pinned digest stays deployable for a rollback. Only tf-ops-deploy writes (the CI mirror step).
  for repo in "${AR_REPOS[@]}"; do
    if ! exists gcloud artifacts repositories describe "$repo" --location="$REGION" "${G[@]}"; then
      run gcloud artifacts repositories create "$repo" --repository-format=docker --location="$REGION" \
        --immutable-tags --description="${repo}: upstream images mirrored by digest (infra/gcp-ops/images.json)" "${G[@]}"
    fi
    run gcloud artifacts repositories add-iam-policy-binding "$repo" --location="$REGION" \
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
  project_grant "$D" roles/run.admin "$RUN_ONLY"
  project_grant "$P" roles/run.viewer "$RUN_ONLY"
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
