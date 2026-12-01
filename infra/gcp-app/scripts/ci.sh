#!/usr/bin/env bash
# infra/gcp-app/scripts/ci.sh: the shell behind .github/workflows/infra-gcp.yml (ACA-2103).
# Kept in one file so the workflow stays readable and the steps are testable without a cloud.
#
#   ci.sh ready <env>          exit 0 if envs/<env>.tfvars has every required value; else print why
#   ci.sh ready-apply <env>    `ready`, plus the HARD CONDITIONS an apply needs (ACA-2149; apps/academorix/docs/src/internal/runbooks/gcp-infra.md §5a)
#   ci.sh image <env>          print the scanner image ref for <env> (content-hash tag of scan/image)
#   ci.sh init <env>           terraform init against <env>'s own state bucket
#   ci.sh plan <env> [args]    terraform plan (extra args passed through)
#   ci.sh apply <env>          terraform apply
#   ci.sh push-image <env>     build and push the scanner image if its tag isn't in the registry yet
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_DIR="$(cd "$ROOT_DIR/../.." && pwd)"
cmd="${1:-}"
env_name="${2:-}"
case "$env_name" in staging | production) ;; *) echo "usage: ci.sh <cmd> staging|production" >&2; exit 2 ;; esac
shift 2
TFVARS="$ROOT_DIR/envs/${env_name}.tfvars"

tfnum() { # name → integer value from the env's tfvars (uncommented lines only)
  sed -n -E "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*([0-9]+)[[:space:]]*(#.*)?$/\1/p" "$TFVARS" | tail -1
}

tfvar() { # name → value from the env's tfvars (uncommented lines only)
  sed -n -E "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*\"([^\"]*)\".*/\1/p" "$TFVARS" | tail -1
}

image() {
  local project region tag
  project="$(tfvar project)"
  region="$(tfvar region)"
  # The tag is a hash of the image source: the same source always means the same tag, so a plan
  # shows an image change only when infra/gcp-app/scan/image changed (tags are immutable).
  tag="src-$(cd "$REPO_DIR" && git ls-files -s infra/gcp-app/scan/image | sha256sum | cut -c1-20)"
  echo "${region}-docker.pkg.dev/${project}/academorix-scan/scanner:${tag}"
}

case "$cmd" in
  ready)
    missing=()
    for v in care_files_bucket encore_service_account; do
      [ -n "$(tfvar "$v")" ] || missing+=("$v")
    done
    if [ ${#missing[@]} -gt 0 ]; then
      echo "envs/${env_name}.tfvars does not set: ${missing[*]} (runbook apps/academorix/docs/src/internal/runbooks/gcp-infra.md §4)"
      exit 1
    fi
    ;;
  ready-apply)
    # The hard conditions of an APPLY (ACA-2149), each one a reason a human can act on. All are checked
    # and all reasons are printed, so one run shows everything that is missing.
    why=()
    # An unset value is reported by the plain readiness check; the shape checks below run only on set
    # values, so the other reasons (the hold included) still show in the same run.
    if ! ready_out="$("$0" ready "$env_name")"; then why+=("$ready_out"); fi
    bucket="$(tfvar care_files_bucket)"
    if [ -n "$bucket" ]; then
      case "$bucket" in
        *care-files*) ;;
        *) why+=("care_files_bucket \"$bucket\" is not an Encore-managed care-files bucket (its name contains care-files)") ;;
      esac
      [ "$bucket" != "example-bucket" ] || why+=("care_files_bucket is the dry-run placeholder")
    fi
    sa="$(tfvar encore_service_account)"
    project="$(tfvar project)"
    if [ -n "$sa" ]; then
      case "$sa" in
        *"@${project}.iam.gserviceaccount.com") ;;
        *) why+=("encore_service_account is not a service account of ${project}") ;;
      esac
    fi
    if [ "$env_name" = production ]; then
      [ "$project" = academorix-prod ] || why+=("production project must be academorix-prod, not ${project}")
      [ "$(tfvar region)" = me-central1 ] || why+=("production region must be me-central1 (Doha), not $(tfvar region)")
      min="$(tfnum scan_min_instances)"
      max="$(tfnum scan_max_instances)"
      { [ -n "$min" ] && [ "$min" -ge 1 ]; } || why+=("production scan_min_instances must be at least 1 (a scanner that scales to zero starts with stale signatures: fail-closed 503s for the first uploads)")
      { [ -n "$max" ] && [ -n "$min" ] && [ "$max" -ge "$min" ]; } || why+=("scan_max_instances must be a number not below scan_min_instances")
      # The hold (HoE + CTO, 23 Nov): no production scanner apply until the CTO has written "CTO: ready" and
      # the owner has set the repository variable. Agents never set it; unset or anything but "true" refuses.
      [ "${GCP_PRODUCTION_SCAN_APPLY_OK:-}" = "true" ] || why+=("the production scanner apply is held (ACA-2149): after \"CTO: ready\" the owner sets the repository variable GCP_PRODUCTION_SCAN_APPLY_OK to true")
    fi
    if [ ${#why[@]} -gt 0 ]; then
      printf '%s\n' "${why[@]}" | sed 's/^/- /'
      exit 1
    fi
    ;;
  image) image ;;
  init)
    cd "$ROOT_DIR"
    terraform init -input=false -backend-config="envs/${env_name}.gcs.tfbackend"
    ;;
  plan)
    cd "$ROOT_DIR"
    terraform plan -input=false -no-color -var-file="envs/${env_name}.tfvars" -var="scan_image=$(image)" "$@"
    ;;
  apply)
    cd "$ROOT_DIR"
    terraform apply -input=false -auto-approve -no-color -var-file="envs/${env_name}.tfvars" -var="scan_image=$(image)"
    ;;
  push-image)
    ref="$(image)"
    if docker manifest inspect "$ref" >/dev/null 2>&1; then
      echo "image already in the registry: $ref"
    else
      docker build --pull -t "$ref" "$REPO_DIR/infra/gcp-app/scan/image"
      node "$REPO_DIR/infra/gcp-app/scan/image/__tests__/smoke.mjs" "$ref"
      docker push "$ref"
    fi
    ;;
  *) echo "unknown command: $cmd" >&2; exit 2 ;;
esac
