#!/usr/bin/env bash
# infra/gcp-vision/scripts/ci.sh: the shell behind .github/workflows/infra-gcp-vision.yml (ACA-847, ACA-841).
# Same commands as the other GCP roots' ci.sh; testable without a cloud (ci/scripts/infra-gcp-vision.test.mjs).
#
#   ci.sh ready <env>          exit 0 if envs/<env>.tfvars can plan: the environment's own project, Doha
#                              (me-central1) only, Encore's account when a switch needs it, and in production
#                              the signed DPIA before any switch; else print why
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

SWITCHES=(enable_video_store enable_eval_bucket enable_registry enable_models_bucket enable_worker_job)

any_switch_on() {
  local s
  for s in "${SWITCHES[@]}"; do
    [ "$(tfbool "$s")" != true ] || return 0
  done
  return 1
}

case "$cmd" in
  ready)
    why=()
    project="$(tfvar project)"
    region="$(tfvar region)"
    want_project="$([ "$env_name" = production ] && echo academorix-prod || echo academorix-staging)"
    [ "$project" = "$want_project" ] || why+=("project must be ${want_project}, not \"${project}\"")
    # Doha only, in every environment: children's video is stored and analysed nowhere else.
    [ "$region" = me-central1 ] || why+=("region must be me-central1 (Doha), not \"${region}\"")
    if any_switch_on; then
      [ -n "$(tfvar encore_service_account)" ] || why+=("encore_service_account is not set (docs/runbooks/gcp-vision.md section 4)")
      if [ "$env_name" = production ] && [ "$(tfbool assessment_signed)" != true ]; then
        why+=("a production switch is on but assessment_signed is not true: the owner signs the video DPIA first")
      fi
    fi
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
