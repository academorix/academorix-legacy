#!/usr/bin/env bash
# gcp-bootstrap.sh: the owner's ONE-TIME set-up of a Google Cloud project for one Terraform root in CI
# (ACA-2103; root figentra-ops: ACA-2121, ACA-2119, ACA-2122). About 15 minutes per project and root.
# Agents never run it; CI runs it only with --dry-run. Runbook: apps/academorix/docs/src/internal/runbooks/gcp-infra.md §3 (gcp-app)
# and §13 (figentra-ops).
#
#   infra/gcp-bootstrap.sh --env staging    [--care-files-bucket <bucket>] [--dry-run]
#   infra/gcp-bootstrap.sh --env production [--care-files-bucket <bucket>] [--dry-run]
#   infra/gcp-bootstrap.sh --root figentra-ops --env production [--dry-run]   (figentra-ops has no staging)
#   (--project / --region override the environment's defaults; --root gcp-app is the default.)
#
# Projects: gcp-app    staging academorix-staging (europe-west1), production academorix-prod (me-central1)
#           figentra-ops  production ONLY, project EXACTLY figentra-ops in Doha (me-central1), in the Figentra
#                      organization 289941899649 beside figentra-tools (owner decision 27 Nov: Figentra
#                      company-wide ops services, no staging ops infra; --env staging is refused). The owner
#                      creates the project and links billing by hand (step 0, printed only). CTO ruling 27 Nov:
#                      Cloud Run takes no resource-name IAM condition, so the project is the boundary; it holds
#                      the ops tools only. figentra-ops refuses any other project (never academorix-prod,
#                      academorix-staging or the old academorix-ops).
#
# What it makes, in the project, idempotently (an existing item is left as it is):
#   0. figentra-ops: nothing. It prints the owner's project creation and billing link, and stops (outside a
#      dry run) if the project does not exist yet. This script never creates a project.
#   1. APIs of the root (gcp-app: run, artifactregistry, iam, iamcredentials, sts, storage,
#      cloudresourcemanager; figentra-ops adds sqladmin, redis, secretmanager, compute, servicenetworking,
#      cloudscheduler and certificatemanager. Cloud Run reaches the private network by Direct VPC egress: no
#      vpcaccess connector; the public way in is the external HTTPS load balancer, infra/figentra-ops/lb.tf).
#   2. Terraform state bucket <project>-tfstate in the project's region: versioned, uniform
#      access, public access prevention enforced (figentra-ops keeps its state under the figentra-ops/ prefix).
#   3. Workload Identity Federation: pool "github", provider "academorix-legacy" (GitHub OIDC),
#      attribute condition = this repository only; attribute.gate = "apply-<environment>" only for
#      a job of infra-gcp.yml on main with that GitHub Environment, otherwise "plan".
#   4. Two CI service accounts per root, no keys:
#        gcp-app: tf-plan@ / tf-deploy@        figentra-ops: tf-ops-plan@ / tf-ops-deploy@
#      plan = pull requests and the nightly drift check (read-only, any ref of the repo);
#      deploy = apply (attribute.gate = apply-<environment> only). Each root's pair lives in its own
#      project, so the scanner's deploy identity gains nothing from the ops root and the other way round.
#   5. The root's own identities, image repositories and narrow grants (below).
#   6. Prints the repository VARIABLES to set (not secrets).
#
# No grant below relies on an IAM condition on a Cloud Run resource name: Google does not list Cloud Run
# among the services that give resource.name to IAM conditions (CTO ruling 27 Nov). Conditions remain only
# on Cloud SQL, Secret Manager and Cloud Storage names, which Google lists.
#
# gcp-app grants (all as narrow as the APIs allow; apps/academorix/docs/src/internal/runbooks/gcp-infra.md §3 explains each):
#   academorix-scan: the service is created ONCE here (a placeholder, ingress all, no invoker) so that
#              the deploy identity's Cloud Run grant can be on that one service: Terraform adopts it on
#              its first apply (the import block in infra/gcp-app/main.tf) and deploys the scanner image.
#   tf-deploy: roles/run.admin on the academorix-scan SERVICE only (a resource-level binding; run.admin,
#              not run.developer, because Terraform also sets the service's run.invoker IAM);
#              custom role academorixRunOperations (run.operations.get only: Terraform waits on the
#              update's long-running operation, which has no service-level IAM) on the project;
#              roles/iam.serviceAccountUser on academorix-scan@ only;
#              roles/artifactregistry.writer on the academorix-scan repository only;
#              custom role academorixBucketIamAdmin (get/set bucket IAM policy) on the care-files
#              bucket only; roles/storage.objectAdmin on the state bucket only;
#              custom role academorixServiceEnable (serviceusage.services.enable / get / list and
#              serviceusage.operations.get; no disable) on the project: Terraform turns on the APIs the
#              services call (Cloud Vision for the community photo check, ACA-987); Service Usage takes no
#              per-API condition, so the role is the narrowest the API allows.
#              NO project-wide Cloud Run role: Encore's own services live in the same project.
#   tf-plan:   roles/run.viewer on the academorix-scan service only; roles/iam.serviceAccountViewer on
#              academorix-scan@; custom role academorixBucketIamView on the care-files bucket;
#              custom role academorixServiceView (serviceusage.services.get / list) on the project;
#              roles/storage.objectViewer on the state bucket. Plans run with -lock=false.
#
# figentra-ops grants (apps/academorix/docs/src/internal/runbooks/gcp-infra.md §13 explains each):
#   runtime:   figentra-{glitchtip,chatwoot,twenty}@ get roles/cloudsql.client and
#              roles/cloudsql.instanceUser on the figentra-ops instance only (IAM condition).
#   tf-ops-deploy: roles/run.admin on the project, UNCONDITIONED (the ops project holds the ops tools
#              only: the project is the boundary); by IAM condition on the resource name, only the ops
#              apps' resources: roles/cloudsql.admin on the figentra-ops instance; custom
#              figentraOpsSecretNames (secret metadata and IAM, NEVER a value: no versions.add, no
#              versions.access) on the secrets glitchtip-*, chatwoot-*, twenty-*, ops-*; custom
#              figentraOpsBucketAdmin on the buckets <project>-{glitchtip,chatwoot,twenty}-*;
#              roles/storage.objectAdmin on the state bucket's figentra-ops/ prefix only.
#              Unconditioned: custom figentraOpsCreate (the Cloud SQL, secret and bucket creates,
#              checked before the resource has a name to match) and, because Memorystore, Cloud Scheduler
#              and VPC networks do not take resource-name conditions, roles/redis.admin,
#              roles/cloudscheduler.admin, roles/compute.networkAdmin and
#              roles/servicenetworking.networksAdmin on the project; for the load-balancer path (lb.tf)
#              roles/compute.loadBalancerAdmin, roles/compute.securityAdmin (Cloud Armor) and
#              roles/certificatemanager.editor on the project (none takes a resource-name condition).
#              roles/iam.serviceAccountUser on the three runtime accounts only;
#              roles/artifactregistry.writer on the four ops repositories only (the image mirror).
#   tf-ops-plan: roles/run.viewer and roles/certificatemanager.viewer on the project, unconditioned; the
#              matching read-only roles under the
#              same conditions; roles/storage.objectViewer on the state bucket's figentra-ops/ prefix. Plans run
#              with -lock=false.
set -euo pipefail

REPO="academorix/academorix-legacy"
# The Figentra organization (figentra-ops is a sibling of figentra-tools in it; owner decision 27 Nov).
FIGENTRA_ORG_ID="289941899649"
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
  gcp-app) STAGING_PROJECT="academorix-staging"; STAGING_REGION="europe-west1"; PROD_PROJECT="academorix-prod" ;;
  figentra-ops) STAGING_PROJECT=""; STAGING_REGION=""; PROD_PROJECT="figentra-ops" ;;
  *) echo "--root must be gcp-app or figentra-ops" >&2; exit 2 ;;
esac
case "$ENV_NAME" in
  staging) PROJECT="${PROJECT:-$STAGING_PROJECT}"; REGION="${REGION:-$STAGING_REGION}" ;;
  production) PROJECT="${PROJECT:-$PROD_PROJECT}"; REGION="${REGION:-me-central1}" ;;
  *) echo "--env must be staging or production" >&2; usage ;;
esac
if [ "$ROOT" = figentra-ops ] && [ "$ENV_NAME" = staging ]; then
  # Owner decision 27 Nov: the ops tools run in production only; staging apps use the same instances (a
  # GlitchTip project per environment, a separate Chatwoot test inbox). Nothing is made for staging.
  echo "--root figentra-ops has no staging environment (production only, owner decision 27 Nov): run --env production" >&2
  exit 2
fi
if [ "$ROOT" = figentra-ops ]; then
  # CTO rulings 1 and 27 Nov: the ops tools never share a project with the apps (academorix-prod holds the
  # children's data; academorix-staging holds Encore and the scanner). tf-ops-deploy gets an UNCONDITIONED
  # run.admin, so the project must be the ops tools' own: exactly figentra-ops.
  [ "$PROJECT" = "$PROD_PROJECT" ] || {
    echo "figentra-ops ${ENV_NAME} goes into its own project only (${PROD_PROJECT}), never ${PROJECT}" >&2
    exit 2
  }
  [ "$REGION" = me-central1 ] || { echo "figentra-ops lives in me-central1 (Doha), not ${REGION}" >&2; exit 2; }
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
  VAR_PREFIX="FIGENTRA_OPS_${ENV_UPPER}"
  APIS=(run.googleapis.com sqladmin.googleapis.com redis.googleapis.com secretmanager.googleapis.com
    artifactregistry.googleapis.com compute.googleapis.com servicenetworking.googleapis.com
    cloudscheduler.googleapis.com iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com
    storage.googleapis.com cloudresourcemanager.googleapis.com certificatemanager.googleapis.com)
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
# True when a describe succeeds (an existing item is left alone). In a dry run: "missing".
exists() {
  [ "$DRY_RUN" -eq 0 ] || return 1
  "$@" >/dev/null 2>&1
}

if [ "$ROOT" = figentra-ops ]; then
  echo "## 0. Project ${PROJECT} (OWNER, by hand, once; this script never creates a project)"
  echo "   gcloud projects create ${PROJECT} --name='Figentra ops' --organization=${FIGENTRA_ORG_ID}"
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
  # The ops identities read and write the figentra-ops/ prefix only (the root's state prefix in its own bucket).
  # The bucket itself matches too: listing objects is checked on the bucket (names only, no content).
  STATE_ONLY="expression=resource.name == \"projects/_/buckets/${STATE_BUCKET}\" || resource.name.startsWith(\"projects/_/buckets/${STATE_BUCKET}/objects/figentra-ops/\"),title=figentra-ops state only"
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
  # Google's public Cloud Run sample: the placeholder only, replaced by the first CI apply.
  local SCAN_PLACEHOLDER_IMAGE="us-docker.pkg.dev/cloudrun/container/hello"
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

  role academorixRunOperations "Read Cloud Run operations (wait on an update; no service access)" "run.operations.get"
  role academorixBucketIamAdmin "Read and set one bucket's IAM policy" "storage.buckets.get,storage.buckets.getIamPolicy,storage.buckets.setIamPolicy"
  role academorixBucketIamView "Read one bucket's IAM policy" "storage.buckets.get,storage.buckets.getIamPolicy"
  role academorixServiceEnable "Turn on and read the project's APIs (no disable)" "serviceusage.services.enable,serviceusage.services.get,serviceusage.services.list,serviceusage.operations.get"
  role academorixServiceView "Read the project's APIs" "serviceusage.services.get,serviceusage.services.list"

  # The service itself, created ONCE here by the owner (CTO ruling 27 Nov): Cloud Run takes no resource-name
  # IAM condition, and creating a service needs a project-level permission, so the deploy identity never
  # creates it. A placeholder (Google's sample image, ingress all, NO invoker: nobody can call it) that
  # Terraform adopts on its first apply (the import block in infra/gcp-app/main.tf) and replaces with the
  # scanner image. Idempotent: an existing service is left alone (the real one after the first apply).
  if ! exists gcloud run services describe "$SCAN_SERVICE" --region="$REGION" "${G[@]}"; then
    run gcloud run deploy "$SCAN_SERVICE" --image="$SCAN_PLACEHOLDER_IMAGE" --region="$REGION" \
      --service-account="$SCAN_SA" --no-allow-unauthenticated --ingress=all --min-instances=0 --max-instances=1 \
      --labels="app=academorix-scan,environment=${ENV_NAME},managed-by=terraform" "${G[@]}"
  fi
  # Resource-level bindings on that one service: run.admin (Terraform updates the service AND sets its
  # run.invoker IAM, which run.developer cannot) and run.viewer for plans. No project-wide Cloud Run role.
  bind gcloud run services add-iam-policy-binding "$SCAN_SERVICE" --region="$REGION" \
    --member="serviceAccount:${DEPLOY_SA}" --role=roles/run.admin "${G[@]}"
  bind gcloud run services add-iam-policy-binding "$SCAN_SERVICE" --region="$REGION" \
    --member="serviceAccount:${PLAN_SA}" --role=roles/run.viewer "${G[@]}"
  # An update returns a long-running operation (projects/<p>/locations/<r>/operations/<id>) that has no
  # service-level IAM: run.operations.get only, read-only, on the project.
  project_grant "serviceAccount:${DEPLOY_SA}" "projects/${PROJECT}/roles/academorixRunOperations" None
  # The APIs the services call are turned on by Terraform, not by hand (infra/gcp-app/vision-api.tf: Cloud
  # Vision for the community photo check, ACA-987). Service Usage takes no per-API condition: enable / get /
  # list on the project, never disable; plans read only.
  project_grant "serviceAccount:${DEPLOY_SA}" "projects/${PROJECT}/roles/academorixServiceEnable" None
  project_grant "serviceAccount:${PLAN_SA}" "projects/${PROJECT}/roles/academorixServiceView" None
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
  # Names the Terraform root uses (infra/figentra-ops): keep in step with it (tools/ci/figentra-ops-*.test.mjs).
  local APPS=(glitchtip chatwoot twenty)
  local AR_REPOS=(figentra-glitchtip figentra-chatwoot figentra-twenty figentra-ops-shared)
  local SQL="projects/${PROJECT}/instances/figentra-ops"
  local SQL_ONLY="expression=resource.name == \"${SQL}\" || resource.name.startsWith(\"${SQL}/\"),title=figentra-ops Cloud SQL only"
  local S="projects/${PROJECT_NUMBER}/secrets"
  local SECRETS_ONLY="expression=resource.name.startsWith(\"${S}/glitchtip-\") || resource.name.startsWith(\"${S}/chatwoot-\") || resource.name.startsWith(\"${S}/twenty-\") || resource.name.startsWith(\"${S}/ops-\"),title=ops secrets only"
  local B="projects/_/buckets/${PROJECT}"
  local BUCKETS_ONLY="expression=resource.name.startsWith(\"${B}-glitchtip-\") || resource.name.startsWith(\"${B}-chatwoot-\") || resource.name.startsWith(\"${B}-twenty-\"),title=ops app buckets only"

  echo "## 5. ${ROOT}: runtime identities, image repositories, narrow grants"
  for app in "${APPS[@]}"; do
    local sa="figentra-${app}@${PROJECT}.iam.gserviceaccount.com"
    if ! exists gcloud iam service-accounts describe "$sa" "${G[@]}"; then
      run gcloud iam service-accounts create "figentra-${app}" \
        --display-name="figentra-${app} runtime (its own database, bucket and secrets)" "${G[@]}"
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

  # The mirror's targets (infra/figentra-ops/images.json): immutable tags and NO cleanup policy, so every
  # pinned digest stays deployable for a rollback. Only tf-ops-deploy writes (the CI mirror step).
  for repo in "${AR_REPOS[@]}"; do
    if ! exists gcloud artifacts repositories describe "$repo" --location="$REGION" "${G[@]}"; then
      run gcloud artifacts repositories create "$repo" --repository-format=docker --location="$REGION" \
        --immutable-tags --description="${repo}: upstream images mirrored by digest (infra/figentra-ops/images.json)" "${G[@]}"
    fi
    bind gcloud artifacts repositories add-iam-policy-binding "$repo" --location="$REGION" \
      --member="serviceAccount:${DEPLOY_SA}" --role=roles/artifactregistry.writer "${G[@]}"
  done

  # Cloud Run creates are in run.admin (project-wide below); these are the conditioned services' creates.
  role figentraOpsCreate "Create the figentra-ops resources (checked before they have a name)" \
    "cloudsql.instances.create,secretmanager.secrets.create,storage.buckets.create"
  role figentraOpsSecretNames "Ops secrets: metadata and IAM only, never a value" \
    "secretmanager.secrets.get,secretmanager.secrets.update,secretmanager.secrets.delete,secretmanager.secrets.getIamPolicy,secretmanager.secrets.setIamPolicy"
  role figentraOpsSecretView "Ops secrets: read metadata and IAM only, never a value" \
    "secretmanager.secrets.get,secretmanager.secrets.getIamPolicy"
  role figentraOpsBucketAdmin "Ops app buckets: settings and IAM, no object access" \
    "storage.buckets.get,storage.buckets.update,storage.buckets.delete,storage.buckets.getIamPolicy,storage.buckets.setIamPolicy"
  role figentraOpsBucketView "Ops app buckets: read settings and IAM" \
    "storage.buckets.get,storage.buckets.getIamPolicy"
  role figentraOpsNetworkView "Read the private services connection" "servicenetworking.services.get"

  local D="serviceAccount:${DEPLOY_SA}"
  local P="serviceAccount:${PLAN_SA}"
  project_grant "$D" "projects/${PROJECT}/roles/figentraOpsCreate" None
  project_grant "$D" roles/cloudsql.admin "$SQL_ONLY"
  project_grant "$P" roles/cloudsql.viewer "$SQL_ONLY"
  # Cloud Run takes no resource-name condition (CTO ruling 27 Nov): the ops project is the boundary.
  project_grant "$D" roles/run.admin None
  project_grant "$P" roles/run.viewer None
  project_grant "$D" "projects/${PROJECT}/roles/figentraOpsSecretNames" "$SECRETS_ONLY"
  project_grant "$P" "projects/${PROJECT}/roles/figentraOpsSecretView" "$SECRETS_ONLY"
  project_grant "$D" "projects/${PROJECT}/roles/figentraOpsBucketAdmin" "$BUCKETS_ONLY"
  project_grant "$P" "projects/${PROJECT}/roles/figentraOpsBucketView" "$BUCKETS_ONLY"
  # Memorystore, Cloud Scheduler and VPC networks take no resource-name condition: project-wide.
  project_grant "$D" roles/redis.admin None
  project_grant "$P" roles/redis.viewer None
  project_grant "$D" roles/cloudscheduler.admin None
  project_grant "$P" roles/cloudscheduler.viewer None
  project_grant "$D" roles/compute.networkAdmin None
  project_grant "$P" roles/compute.networkViewer None
  project_grant "$D" roles/servicenetworking.networksAdmin None
  project_grant "$P" "projects/${PROJECT}/roles/figentraOpsNetworkView" None
  # The load-balancer path (CTO 27 Nov, infra/figentra-ops/lb.tf): serverless NEGs, backend services, the URL
  # map, the HTTPS proxy, the SSL policy, the forwarding rule and its address; Cloud Armor; Google-managed
  # certificates in Certificate Manager. None takes a resource-name condition: project-wide, in the ops-only
  # project. The plan identity reads them through compute.networkViewer (above) and certificatemanager.viewer.
  project_grant "$D" roles/compute.loadBalancerAdmin None
  project_grant "$D" roles/compute.securityAdmin None
  project_grant "$D" roles/certificatemanager.editor None
  project_grant "$P" roles/certificatemanager.viewer None
  echo "# ${PROJECT} holds the ops tools only: the project-wide roles above reach nothing else (runbook §13)."
}

if [ "$ROOT" = gcp-app ]; then app_root; else ops_root; fi

echo
echo "## 6. GitHub REPOSITORY VARIABLES (not secrets; runbook §3 / §13): record them in Infisical, then set:"
echo "gh variable set ${VAR_PREFIX}_WIF_PROVIDER --repo ${REPO} --body '${POOL_ID}/providers/${PROVIDER}'"
echo "gh variable set ${VAR_PREFIX}_DEPLOY_SA --repo ${REPO} --body '${DEPLOY_SA}'"
echo "gh variable set ${VAR_PREFIX}_PLAN_SA --repo ${REPO} --body '${PLAN_SA}'"
