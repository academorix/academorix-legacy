#!/usr/bin/env bash
# infra/figentra-ops/scripts/ci.sh: the shell behind the figentra-ops jobs of .github/workflows/infra-gcp.yml
# (ACA-2121, ACA-2119, ACA-2122). Same commands as infra/gcp-app/scripts/ci.sh, so the plan and drift
# matrices call either root the same way; testable without a cloud (packages/academorix/cli/__tests__/ci/infra-gcp.test.mjs).
#
# PRODUCTION ONLY (owner decision 27 Nov): <env> must be production; staging is refused (exit 2).
#
#   ci.sh ready <env>          exit 0 if envs/<env>.tfvars can plan (project, region, the decisions the root
#                              has no default for); else print why
#   ci.sh ready-apply <env>    `ready`, plus what an APPLY needs: the owner's apply switch FIGENTRA_OPS_APPLY=true
#                              (the repository variable, set after the owner's cost yes,
#                              apps/academorix/docs/src/internal/runbooks/figentra-ops-cost.md; the workflow passes it in)
#   ci.sh registry <env>       print the environment's Artifact Registry host
#   ci.sh images <env>         print "<source>@<digest> <copy>:<tag> <digest>" per image of images.json
#   ci.sh mirror <env>         copy each pinned upstream image unchanged (same digest) into the environment's
#                              registry, if not there yet; a tag already holding another digest fails
#   ci.sh init <env>           terraform init against <env>'s state (envs/<env>.gcs.tfbackend)
#   ci.sh plan <env> [args]    terraform plan (extra args passed through)
#   ci.sh apply <env>          terraform apply
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cmd="${1:-}"
env_name="${2:-}"
case "$env_name" in
  production) ;;
  staging) echo "figentra-ops has no staging environment (production only, owner decision 27 Nov): staging apps use the production instances" >&2; exit 2 ;;
  *) echo "usage: ci.sh <cmd> production" >&2; exit 2 ;;
esac
shift 2
TFVARS="$ROOT_DIR/envs/${env_name}.tfvars"
IMAGES="$ROOT_DIR/images.json"

tfvar() { # name → string value from the env's tfvars (uncommented lines only)
  sed -n -E "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*\"([^\"]*)\".*/\1/p" "$TFVARS" | tail -1
}

tfbool() { # name → true / false from the env's tfvars (uncommented lines only)
  sed -n -E "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*(true|false)[[:space:]]*(#.*)?$/\1/p" "$TFVARS" | tail -1
}

registry() { echo "$(tfvar region)-docker.pkg.dev"; }

images() {
  local project
  project="$(tfvar project)"
  jq -r --arg reg "$(registry)/${project}" \
    '.images | to_entries[] | .value | "\(.source)@\(.digest) \($reg)/\(.repository)/\(.name):\(.tag) \(.digest)"' \
    "$IMAGES"
}

case "$cmd" in
  ready)
    why=()
    project="$(tfvar project)"
    region="$(tfvar region)"
    # The ops tools have their OWN project in Doha (CTO ruling 27 Nov: the project is the IAM boundary);
    # never an app project (academorix-prod, academorix-staging).
    want_project="figentra-ops"
    want_region="me-central1"
    [ "$project" = "$want_project" ] || why+=("project must be ${want_project}, not \"${project}\" (CTO rulings 1 and 27 Nov)")
    [ "$region" = "$want_region" ] || why+=("region must be ${want_region}, not \"${region}\"")
    # The root has no default for these on purpose: a plan refuses without them.
    [ -n "$(tfbool public_ingestion)" ] || why+=("public_ingestion is not decided (a CTO decision: apps/academorix/docs/src/internal/runbooks/gcp-glitchtip.md section 2)")
    [ -n "$(tfbool chatwoot_behind_cloudflare_access)" ] || why+=("chatwoot_behind_cloudflare_access is not decided (a CTO decision: apps/academorix/docs/src/internal/runbooks/gcp-chatwoot.md section 2)")
    if [ ${#why[@]} -gt 0 ]; then
      echo "envs/${env_name}.tfvars: $(printf '%s; ' "${why[@]}" | sed 's/; $//')"
      exit 1
    fi
    ;;
  ready-apply)
    why=()
    if ! ready_out="$("$0" ready "$env_name")"; then why+=("$ready_out"); fi
    # The owner's apply switch: no ops apply until the owner's cost yes (apps/academorix/docs/src/internal/runbooks/figentra-ops-cost.md) and
    # the repository variable set by the owner. The jobs are already skipped without it; this repeats the
    # check inside the job. Agents never set it; anything but exactly "true" refuses.
    [ "${FIGENTRA_OPS_APPLY:-}" = "true" ] || why+=("the figentra-ops apply is off: after the cost yes (apps/academorix/docs/src/internal/runbooks/figentra-ops-cost.md) the owner sets the repository variable FIGENTRA_OPS_APPLY to true")
    if [ ${#why[@]} -gt 0 ]; then
      printf '%s\n' "${why[@]}" | sed 's/^/- /'
      exit 1
    fi
    ;;
  registry) registry ;;
  images) images ;;
  mirror)
    command -v skopeo >/dev/null || { echo "skopeo is not installed" >&2; exit 1; }
    images | while read -r src dst digest; do
      repo="${dst%:*}"
      if skopeo inspect --raw "docker://${repo}@${digest}" >/dev/null 2>&1; then
        echo "already mirrored: ${dst} (${digest})"
        continue
      fi
      # --all keeps the multi-platform index; --preserve-digests refuses any rewrite of a manifest.
      skopeo copy --all --preserve-digests --retry-times 3 "docker://${src}" "docker://${dst}"
      got="sha256:$(skopeo inspect --raw "docker://${dst}" | sha256sum | cut -d' ' -f1)"
      [ "$got" = "$digest" ] || { echo "mirror of ${src} has digest ${got}, not ${digest}" >&2; exit 1; }
      echo "mirrored: ${dst} (${digest})"
    done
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
    cd "$ROOT_DIR"
    terraform apply -input=false -auto-approve -no-color -var-file="envs/${env_name}.tfvars"
    ;;
  *) echo "unknown command: $cmd" >&2; exit 2 ;;
esac
