#!/usr/bin/env bash
# infra/stacks/academorix/vision/scripts/bootstrap.sh: the owner's ONE-TIME set-up of one app project for the vision root
# (ACA-847, ACA-841). Agents never run it; CI runs it only with --dry-run, which prints the commands and
# changes nothing. Runbook: docs/runbooks/gcp-vision.md section 3.
#
#   infra/stacks/academorix/vision/scripts/bootstrap.sh --env staging    [--dry-run]
#   infra/stacks/academorix/vision/scripts/bootstrap.sh --env production [--dry-run]
#
# Projects: staging academorix-staging, production academorix-prod. Region: me-central1 (Doha) in both,
# fixed: there is no option to change it. The GPU job's repository is in europe-west4 (owner decision
# 27 Nov: GPU processing in the EU; storage stays in Doha), also fixed.
# Needs first: infra/bootstrap/gcp/bootstrap.sh --env <env> (gcp-app), which made the state bucket and the
# Workload Identity pool "github" this script reuses.
#
# What it makes, idempotently (an existing item is left as it is):
#   1. The APIs the root uses (run, artifactregistry, cloudkms, storage, iam, iamcredentials, sts,
#      cloudresourcemanager).
#   2. Workload Identity Federation: provider "academorix-vision" in the pool "github", this repository
#      only. attribute.gate = "vision-apply-<environment>" only for a job of infra-gcp-vision.yml on main
#      that runs in that GitHub Environment, otherwise "vision-plan". The values never overlap the
#      gcp-app / gcp-ops gates ("apply-<env>", "plan"), so neither root can take the other's identity.
#   3. Service accounts, no keys: tf-vision-plan (read-only; pull requests, apply-off plans),
#      tf-vision-deploy (apply only), academorix-vision-worker (the CPU job's runtime identity) and
#      academorix-vision-gpu (the GPU jobs' runtime identity), both with NO role here: Terraform grants
#      the worker read on raw/ and both read on the models bucket, nothing more (every derived/ write is an
#      API-signed URL).
#   4. Custom roles with exact permission lists, and the CI identities' grants, each limited by an IAM
#      condition to this root's resources (buckets <project>-vision-*, key ring academorix-vision,
#      repositories academorix-vision (me-central1) and academorix-vision-gpu (europe-west4), jobs
#      academorix-vision-worker and academorix-vision-gpu) and the state bucket's gcp-vision/ prefix. The three runtime roles Terraform binds on single resources:
#        academorixVisionJobRunner   run.jobs.runWithOverrides, run.executions.get, run.executions.list
#        academorixVisionApiUploads  storage.objects.create, .get, .delete, .list
#        academorixVisionApiResults  storage.objects.create, .get, .delete (derived/ only: the signed URLs
#                                    for the blurred copy and result.json, and the cleanup)
#   5. Prints the repository VARIABLES to set (not secrets). It never sets GCP_VISION_APPLY: that is the
#      owner's separate yes (runbook section 5).
set -euo pipefail

REPO="academorix/academorix-legacy"
WORKFLOW="${REPO}/.github/workflows/infra-gcp-vision.yml@refs/heads/main"
POOL="github"
PROVIDER="academorix-vision"
REGION="me-central1"
GPU_REGION="europe-west4"
ENV_NAME=""
DRY_RUN=0

usage() { sed -n '2,8p' "$0"; exit 2; }
while [ $# -gt 0 ]; do
  case "$1" in
    --env) ENV_NAME="${2:-}"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h | --help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done

case "$ENV_NAME" in
  staging) PROJECT="academorix-staging" ;;
  production) PROJECT="academorix-prod" ;;
  *) echo "--env must be staging or production" >&2; usage ;;
esac

ENV_UPPER="$(printf '%s' "$ENV_NAME" | tr '[:lower:]' '[:upper:]')"
VAR_PREFIX="GCP_VISION_${ENV_UPPER}"
STATE_BUCKET="${PROJECT}-tfstate"
PLAN_SA="tf-vision-plan@${PROJECT}.iam.gserviceaccount.com"
DEPLOY_SA="tf-vision-deploy@${PROJECT}.iam.gserviceaccount.com"
WORKER_SA="academorix-vision-worker@${PROJECT}.iam.gserviceaccount.com"
GPU_SA="academorix-vision-gpu@${PROJECT}.iam.gserviceaccount.com"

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

if [ "$DRY_RUN" -eq 0 ]; then
  command -v gcloud >/dev/null || { echo "gcloud is not installed" >&2; exit 1; }
  echo "Root gcp-vision: project ${PROJECT} (${ENV_NAME}), region ${REGION}. Signed in as: $(gcloud config get-value account 2>/dev/null)"
  read -r -p "Continue? [y/N] " yn
  [ "$yn" = "y" ] || exit 1
  PROJECT_NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')" || {
    echo "project ${PROJECT} not found or not readable" >&2
    exit 1
  }
  gcloud storage buckets describe "gs://${STATE_BUCKET}" --project "$PROJECT" >/dev/null 2>&1 || {
    echo "gs://${STATE_BUCKET} is missing: run infra/bootstrap/gcp/bootstrap.sh --env ${ENV_NAME} first" >&2
    exit 1
  }
  gcloud iam workload-identity-pools describe "$POOL" --location=global --project "$PROJECT" >/dev/null 2>&1 || {
    echo "the Workload Identity pool \"${POOL}\" is missing: run infra/bootstrap/gcp/bootstrap.sh --env ${ENV_NAME} first" >&2
    exit 1
  }
else
  echo "# DRY RUN (gcp-vision, ${ENV_NAME}): nothing is changed; the commands are printed only."
  PROJECT_NUMBER="<PROJECT_NUMBER>"
fi
G=(--project "$PROJECT" --quiet)
POOL_ID="projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}"

echo "## 1. APIs"
run gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudkms.googleapis.com \
  storage.googleapis.com iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
  cloudresourcemanager.googleapis.com "${G[@]}"

echo "## 2. Workload Identity Federation: provider ${PROVIDER} (GitHub OIDC, ${REPO} only)"
GATE='(assertion.ref == "refs/heads/main" && assertion.job_workflow_ref == "'"${WORKFLOW}"'" && has(assertion.environment)) ? "vision-apply-" + assertion.environment : "vision-plan"'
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

echo "## 3. Service accounts (no keys)"
sa_create() { # name display-name
  if ! exists gcloud iam service-accounts describe "${1}@${PROJECT}.iam.gserviceaccount.com" "${G[@]}"; then
    run gcloud iam service-accounts create "$1" --display-name="$2" "${G[@]}"
  fi
}
sa_create tf-vision-plan "Terraform plan (infra-gcp-vision.yml, read-only)"
sa_create tf-vision-deploy "Terraform apply (infra-gcp-vision.yml, gcp-vision resources only)"
sa_create academorix-vision-worker "Vision worker job runtime (no role; bucket-prefix grants from Terraform)"
sa_create academorix-vision-gpu "Vision GPU job runtime, EU (no role; weights read from Terraform)"
run gcloud iam service-accounts add-iam-policy-binding "$PLAN_SA" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/${POOL_ID}/attribute.gate/vision-plan" "${G[@]}"
run gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/${POOL_ID}/attribute.gate/vision-apply-${ENV_NAME}" "${G[@]}"
# The deploy identity sets the runtime accounts as the jobs' identities; the plan identity reads them.
for runtime_sa in "$WORKER_SA" "$GPU_SA"; do
  run gcloud iam service-accounts add-iam-policy-binding "$runtime_sa" \
    --member="serviceAccount:${DEPLOY_SA}" --role=roles/iam.serviceAccountUser "${G[@]}"
  run gcloud iam service-accounts add-iam-policy-binding "$runtime_sa" \
    --member="serviceAccount:${PLAN_SA}" --role=roles/iam.serviceAccountViewer "${G[@]}"
done

echo "## 4. Custom roles and the CI identities' grants (gcp-vision resources only)"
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

# Bound by Terraform on one job / one bucket prefix (never on the project).
role academorixVisionJobRunner "Start the vision worker job with overrides and read its executions" \
  "run.jobs.runWithOverrides,run.executions.get,run.executions.list"
role academorixVisionApiUploads "Video uploads: open sessions, read, delete, list" \
  "storage.objects.create,storage.objects.get,storage.objects.delete,storage.objects.list"
role academorixVisionApiResults "Video job outputs: create (signed URLs), read and delete" \
  "storage.objects.create,storage.objects.get,storage.objects.delete"
# The CI identities.
role academorixVisionCreate "Create the gcp-vision resources (checked before they have a name)" \
  "storage.buckets.create,artifactregistry.repositories.create,cloudkms.keyRings.create,cloudkms.cryptoKeys.create,run.jobs.create,run.operations.get,resourcemanager.projects.get"
role academorixVisionBucketAdmin "Vision buckets: settings and IAM, no object access" \
  "storage.buckets.get,storage.buckets.update,storage.buckets.delete,storage.buckets.getIamPolicy,storage.buckets.setIamPolicy"
role academorixVisionBucketView "Vision buckets: read settings and IAM" \
  "storage.buckets.get,storage.buckets.getIamPolicy"
role academorixVisionProjectView "Read the project (its number, for the Cloud Storage service agent)" \
  "resourcemanager.projects.get"

B="projects/_/buckets/${PROJECT}-vision-"
BUCKETS_ONLY="expression=resource.name.startsWith(\"${B}\"),title=gcp-vision buckets only"
KMS_ONLY="expression=resource.name.startsWith(\"projects/${PROJECT}/locations/${REGION}/keyRings/academorix-vision\"),title=gcp-vision key ring only"
AR_ONLY="expression=resource.name.startsWith(\"projects/${PROJECT}/locations/${REGION}/repositories/academorix-vision\") || resource.name.startsWith(\"projects/${PROJECT}/locations/${GPU_REGION}/repositories/academorix-vision-gpu\"),title=gcp-vision repositories only"
RUN_ONLY="expression=resource.name.endsWith(\"/jobs/academorix-vision-worker\") || resource.name.extract(\"/jobs/{job}/\") == \"academorix-vision-worker\" || resource.name.endsWith(\"/jobs/academorix-vision-gpu\") || resource.name.extract(\"/jobs/{job}/\") == \"academorix-vision-gpu\",title=gcp-vision jobs only"
STATE_ONLY="expression=resource.name == \"projects/_/buckets/${STATE_BUCKET}\" || resource.name.startsWith(\"projects/_/buckets/${STATE_BUCKET}/objects/gcp-vision/\"),title=gcp-vision state only"

D="serviceAccount:${DEPLOY_SA}"
P="serviceAccount:${PLAN_SA}"
project_grant "$D" "projects/${PROJECT}/roles/academorixVisionCreate" None
project_grant "$P" "projects/${PROJECT}/roles/academorixVisionProjectView" None
project_grant "$D" "projects/${PROJECT}/roles/academorixVisionBucketAdmin" "$BUCKETS_ONLY"
project_grant "$P" "projects/${PROJECT}/roles/academorixVisionBucketView" "$BUCKETS_ONLY"
project_grant "$D" roles/cloudkms.admin "$KMS_ONLY"
project_grant "$P" roles/cloudkms.viewer "$KMS_ONLY"
project_grant "$D" roles/artifactregistry.admin "$AR_ONLY"
project_grant "$P" roles/artifactregistry.reader "$AR_ONLY"
project_grant "$D" roles/run.admin "$RUN_ONLY"
project_grant "$P" roles/run.viewer "$RUN_ONLY"
run gcloud storage buckets add-iam-policy-binding "gs://${STATE_BUCKET}" \
  --member="$D" --role=roles/storage.objectAdmin --condition="$STATE_ONLY" "${G[@]}"
run gcloud storage buckets add-iam-policy-binding "gs://${STATE_BUCKET}" \
  --member="$P" --role=roles/storage.objectViewer --condition="$STATE_ONLY" "${G[@]}"

echo
echo "## 5. GitHub REPOSITORY VARIABLES (not secrets; runbook section 3): record them in Infisical, then set:"
echo "gh variable set ${VAR_PREFIX}_WIF_PROVIDER --repo ${REPO} --body '${POOL_ID}/providers/${PROVIDER}'"
echo "gh variable set ${VAR_PREFIX}_DEPLOY_SA --repo ${REPO} --body '${DEPLOY_SA}'"
echo "gh variable set ${VAR_PREFIX}_PLAN_SA --repo ${REPO} --body '${PLAN_SA}'"
echo "(GCP_VISION_APPLY is NOT set here: it is the owner's separate yes, runbook section 5.)"
