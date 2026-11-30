#!/usr/bin/env bash
# infra/gcp-vision/scripts/ci.sh: the shell behind .github/workflows/infra-gcp-vision.yml (ACA-847, ACA-841).
# Same commands as the other GCP roots' ci.sh; testable without a cloud (packages/academorix/cli/__tests__/ci/infra-gcp-vision.test.mjs).
#
#   ci.sh ready <env>          exit 0 if envs/<env>.tfvars can plan: the environment's own project, storage
#                              in Doha (me-central1) only, the GPU job in europe-west4 with us-central1 as
#                              the only fallback, Encore's account when a switch needs it, and in production
#                              the signed DPIA before any switch (and the EU / US processing addendum before
#                              a GPU switch), every input a switched-on job needs (the images pinned by
#                              digest, never a tag); else print why (CI then skips the plan with a notice)
#   ci.sh ready-apply <env>    `ready`, plus the owner's switch: GCP_VISION_APPLY must be "true" in the
#                              environment (the workflow passes the repository variable). Unset refuses.
#   ci.sh init <env>           terraform init against <env>'s state (envs/<env>.gcs.tfbackend)
#   ci.sh plan <env> [args]    terraform plan (extra args passed through)
#   ci.sh apply <env>          terraform apply (refused unless ready-apply passes)
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cmd="${1:-}"
env_name="${2:-}"
case "$env_name" in staging | production) ;; *) echo "usage: ci.sh <cmd> staging|production" >&2; exit 2 ;; esac
shift 2
TFVARS="$ROOT_DIR/envs/${env_name}.tfvars"

tfvar() { # name → string value from the env's tfvars (uncommented lines only)
  sed -n -E "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*\"([^\"]*)\".*/\1/p" "$TFVARS" | tail -1
}

tfbool() { # name → true / false from the env's tfvars (uncommented lines only)
  sed -n -E "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*(true|false)[[:space:]]*(#.*)?$/\1/p" "$TFVARS" | tail -1
}

GPU_SWITCHES=(enable_gpu_registry enable_gpu_job enable_gpu_us_fallback)
SWITCHES=(enable_video_store enable_eval_bucket enable_registry enable_models_bucket enable_worker_job "${GPU_SWITCHES[@]}")

any_on() { # switch names → 0 if any is true in the env's tfvars
  local s
  for s in "$@"; do
    [ "$(tfbool "$s")" != true ] || return 0
  done
  return 1
}
any_switch_on() { any_on "${SWITCHES[@]}"; }
is_on() { [ "$(tfbool "$1")" = true ]; }

# An image runs only by digest (variables.tf refuses a tag too): a tag can be moved after review.
DIGEST_RE='^[^:@]+(:[0-9]+)?/[^:@]+@sha256:[0-9a-f]{64}$'

case "$cmd" in
  ready)
    why=()
    project="$(tfvar project)"
    region="$(tfvar region)"
    want_project="$([ "$env_name" = production ] && echo academorix-prod || echo academorix-staging)"
    [ "$project" = "$want_project" ] || why+=("project must be ${want_project}, not \"${project}\"")
    # Storage in Doha only, in every environment: children's video is stored nowhere else.
    [ "$region" = me-central1 ] || why+=("region must be me-central1 (Doha), not \"${region}\"")
    # The GPU job (owner decision 27 Nov): the EU, and one declared US fallback; nothing else, ever.
    gpu_region="$(tfvar gpu_region)"
    gpu_fallback="$(tfvar gpu_fallback_region)"
    [ -z "$gpu_region" ] || [ "$gpu_region" = europe-west4 ] ||
      why+=("gpu_region must be europe-west4, not \"${gpu_region}\"")
    [ -z "$gpu_fallback" ] || [ "$gpu_fallback" = us-central1 ] ||
      why+=("gpu_fallback_region must be us-central1, not \"${gpu_fallback}\"")
    if any_switch_on; then
      [ -n "$(tfvar encore_service_account)" ] || why+=("encore_service_account is not set (apps/academorix/docs/src/internal/runbooks/gcp-vision.md section 4)")
      if [ "$env_name" = production ] && [ "$(tfbool assessment_signed)" != true ]; then
        why+=("a production switch is on but assessment_signed is not true: the owner signs the video DPIA first")
      fi
      if [ "$env_name" = production ] && any_on "${GPU_SWITCHES[@]}" && [ "$(tfbool gpu_transfer_assessed)" != true ]; then
        why+=("a production GPU switch is on but gpu_transfer_assessed is not true: the owner signs the EU / US processing addendum first")
      fi
    fi
    # What variables.tf needs for the switches that are on, named here so that a tfvars still waiting for
    # an input skips the plan with a notice instead of failing it.
    if is_on enable_worker_job; then
      for s in enable_video_store enable_registry enable_models_bucket; do
        is_on "$s" || why+=("enable_worker_job needs ${s}")
      done
      for v in worker_image callback_url weights_key weights_sha256; do
        [ -n "$(tfvar "$v")" ] || why+=("enable_worker_job needs ${v}")
      done
    fi
    if is_on enable_gpu_job; then
      for s in enable_worker_job enable_gpu_registry; do
        is_on "$s" || why+=("enable_gpu_job needs ${s}")
      done
      [ -n "$(tfvar gpu_worker_image)" ] || why+=("enable_gpu_job needs gpu_worker_image")
    fi
    if is_on enable_gpu_us_fallback && ! is_on enable_gpu_job; then
      why+=("enable_gpu_us_fallback needs enable_gpu_job")
    fi
    for v in worker_image gpu_worker_image; do
      img="$(tfvar "$v")"
      [ -z "$img" ] || [[ "$img" =~ $DIGEST_RE ]] || why+=("${v} must be pinned by digest (…@sha256:<64 hex>), not a tag")
    done
    if [ ${#why[@]} -gt 0 ]; then
      echo "envs/${env_name}.tfvars: $(printf '%s; ' "${why[@]}" | sed 's/; $//')"
      exit 1
    fi
    ;;
  ready-apply)
    why=()
    if ! ready_out="$("$0" ready "$env_name")"; then why+=("$ready_out"); fi
    # The owner's switch, checked here too, so an edited workflow condition alone can never apply.
    [ "${GCP_VISION_APPLY:-}" = "true" ] || why+=("apply off: owner's yes pending (GCP_VISION_APPLY)")
    if [ ${#why[@]} -gt 0 ]; then
      printf '%s\n' "${why[@]}" | sed 's/^/- /'
      exit 1
    fi
    ;;
  init)
    cd "$ROOT_DIR"
    terraform init -input=false -backend-config="envs/${env_name}.gcs.tfbackend"
    ;;
  plan)
    cd "$ROOT_DIR"
    terraform plan -input=false -no-color -var-file="envs/${env_name}.tfvars" "$@"
    ;;
  apply)
    if ! refusal="$("$0" ready-apply "$env_name")"; then
      echo "apply refused:" >&2
      echo "$refusal" >&2
      exit 1
    fi
    cd "$ROOT_DIR"
    terraform apply -input=false -auto-approve -no-color -var-file="envs/${env_name}.tfvars"
    ;;
  *) echo "unknown command: $cmd" >&2; exit 2 ;;
esac
