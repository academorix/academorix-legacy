#!/usr/bin/env bash
# gcp-bootstrap.sh: the owner's ONE-TIME set-up of a Google Cloud project for Terraform in CI
# (ACA-2103). About 15 minutes per project. Agents never run it; CI never runs it.
# Runbook: docs/runbooks/gcp-infra.md §3.
#
#   infra/gcp-bootstrap.sh --env staging    [--care-files-bucket <bucket>] [--dry-run]
#   infra/gcp-bootstrap.sh --env production [--care-files-bucket <bucket>] [--dry-run]
#   (--project / --region override the environment's defaults; --root gcp-app is the default and
#    the only root today; infra/gcp-ops will reuse the generic part with its own --root.)
#
# What it makes, in the project, idempotently (an existing item is left as it is):
#   1. APIs: run, artifactregistry, iam, iamcredentials, sts, storage, cloudresourcemanager.
#   2. Terraform state bucket <project>-tfstate in the project's region: versioned, uniform
#      access, public access prevention enforced.
#   3. Workload Identity Federation: pool "github", provider "academorix-legacy" (GitHub OIDC),
#      attribute condition = this repository only; attribute.gate = "apply-<environment>" only for
#      a job of infra-gcp.yml on main with that GitHub Environment, otherwise "plan".
#   4. Two CI service accounts, no keys:
#        tf-plan@    plan on pull requests and the nightly drift check (read-only, any ref of the repo)
#        tf-deploy@  apply (attribute.gate = apply-<environment> only)
#   5. For root gcp-app: the scanner's runtime service account academorix-scan@ (no roles in the
#      project), the Artifact Registry repository academorix-scan (docker, immutable tags), and the
#      narrow grants below.
#   6. Prints the repository VARIABLES to set (not secrets).
#
# Grants (all as narrow as the APIs allow; docs/runbooks/gcp-infra.md §3 explains each):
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

usage() { sed -n '2,12p' "$0"; exit 2; }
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

case "$ENV_NAME" in
  staging) PROJECT="${PROJECT:-academorix-staging}"; REGION="${REGION:-europe-west1}" ;;
  production) PROJECT="${PROJECT:-academorix-prod}"; REGION="${REGION:-me-central1}" ;;
  *) echo "--env must be staging or production" >&2; usage ;;
esac
[ "$ROOT" = "gcp-app" ] || { echo "only --root gcp-app exists today" >&2; exit 2; }

STATE_BUCKET="${PROJECT}-tfstate"
PLAN_SA="tf-plan@${PROJECT}.iam.gserviceaccount.com"
DEPLOY_SA="tf-deploy@${PROJECT}.iam.gserviceaccount.com"
SCAN_SA="academorix-scan@${PROJECT}.iam.gserviceaccount.com"
AR_REPO="academorix-scan"
SCAN_SERVICE="academorix-scan"
ENV_UPPER="$(printf '%s' "$ENV_NAME" | tr '[:lower:]' '[:upper:]')"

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
  echo "Project ${PROJECT} (${ENV_NAME}), region ${REGION}. Signed in as: $(gcloud config get-value account 2>/dev/null)"
  read -r -p "Continue? [y/N] " yn
  [ "$yn" = "y" ] || exit 1
  PROJECT_NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
else
  echo "# DRY RUN: nothing is changed; the commands are printed only."
  PROJECT_NUMBER="<PROJECT_NUMBER>"
fi
G=(--project "$PROJECT" --quiet)
POOL_ID="projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}"

echo "## 1. APIs"
run gcloud services enable run.googleapis.com artifactregistry.googleapis.com iam.googleapis.com \
  iamcredentials.googleapis.com sts.googleapis.com storage.googleapis.com \
  cloudresourcemanager.googleapis.com "${G[@]}"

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

echo "## 4. CI service accounts (no keys)"
for sa in tf-plan tf-deploy; do
  if ! exists gcloud iam service-accounts describe "${sa}@${PROJECT}.iam.gserviceaccount.com" "${G[@]}"; then
    run gcloud iam service-accounts create "$sa" --display-name="Terraform ${sa#tf-} (infra-gcp.yml, ${ROOT})" "${G[@]}"
  fi
done
run gcloud iam service-accounts add-iam-policy-binding "$PLAN_SA" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/${POOL_ID}/attribute.repository/${REPO}" "${G[@]}"
run gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/${POOL_ID}/attribute.gate/apply-${ENV_NAME}" "${G[@]}"
run gcloud storage buckets add-iam-policy-binding "gs://${STATE_BUCKET}" \
  --member="serviceAccount:${DEPLOY_SA}" --role=roles/storage.objectAdmin "${G[@]}"
run gcloud storage buckets add-iam-policy-binding "gs://${STATE_BUCKET}" \
  --member="serviceAccount:${PLAN_SA}" --role=roles/storage.objectViewer "${G[@]}"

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

# Custom roles (created once; an update keeps them exact).
role() { # id title permissions
  if exists gcloud iam roles describe "$1" "${G[@]}"; then
    run gcloud iam roles update "$1" --title="$2" --permissions="$3" "${G[@]}"
  else
    run gcloud iam roles create "$1" --title="$2" --permissions="$3" --stage=GA "${G[@]}"
  fi
}
role academorixRunCreate "Create the academorix-scan Cloud Run service" "run.services.create,run.operations.get"
role academorixBucketIamAdmin "Read and set one bucket's IAM policy" "storage.buckets.get,storage.buckets.getIamPolicy,storage.buckets.setIamPolicy"
role academorixBucketIamView "Read one bucket's IAM policy" "storage.buckets.get,storage.buckets.getIamPolicy"

SCAN_ONLY="expression=resource.name.endsWith(\"/services/${SCAN_SERVICE}\") || resource.name.contains(\"/services/${SCAN_SERVICE}/\"),title=academorix-scan only"
run gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:${DEPLOY_SA}" \
  --role=roles/run.admin --condition="$SCAN_ONLY" --quiet
run gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:${DEPLOY_SA}" \
  --role="projects/${PROJECT}/roles/academorixRunCreate" --condition=None --quiet
run gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:${PLAN_SA}" \
  --role=roles/run.viewer --condition="$SCAN_ONLY" --quiet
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

echo
echo "## 6. GitHub REPOSITORY VARIABLES (not secrets; runbook §3): record them in Infisical, then set:"
echo "gh variable set GCP_${ENV_UPPER}_WIF_PROVIDER --repo ${REPO} --body '${POOL_ID}/providers/${PROVIDER}'"
echo "gh variable set GCP_${ENV_UPPER}_DEPLOY_SA --repo ${REPO} --body '${DEPLOY_SA}'"
echo "gh variable set GCP_${ENV_UPPER}_PLAN_SA --repo ${REPO} --body '${PLAN_SA}'"
