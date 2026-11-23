#!/usr/bin/env bash
# infra/gcp-app/scripts/ci.sh: the shell behind .github/workflows/infra-gcp.yml (ACA-2103).
# Kept in one file so the workflow stays readable and the steps are testable without a cloud.
#
#   ci.sh ready <env>          exit 0 if envs/<env>.tfvars has every required value; else print why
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
      echo "envs/${env_name}.tfvars does not set: ${missing[*]} (runbook docs/runbooks/gcp-infra.md §4)"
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
      node "$REPO_DIR/infra/gcp-app/scan/image/test/smoke.mjs" "$ref"
      docker push "$ref"
    fi
    ;;
  *) echo "unknown command: $cmd" >&2; exit 2 ;;
esac
