#!/usr/bin/env bash
# One-command rollback for every deployed surface. A HUMAN runs this (docs/runbooks/incident.md §4).
#
#   bash tools/scripts/rollback.sh staging                       # console + landing: previous Worker version
#   bash tools/scripts/rollback.sh prod frontends                # asks you to type "prod"
#   bash tools/scripts/rollback.sh prod console --version <id>   # a specific Worker version
#   bash tools/scripts/rollback.sh prod backend --sha <ref>      # redeploy a known-good commit to Encore
#   bash tools/scripts/rollback.sh prod all --sha <ref>          # backend + console + landing
#   bash tools/scripts/rollback.sh staging --list                # recent Worker versions, to pick one
#
# Targets: backend | console | web | frontends (console + web, the default) | all.
#
# Frontends: `wrangler rollback` re-points the Worker at its previous version (or --version). It
#   cannot undo a change to bindings (KV / D1 / rate limiters) made by the bad deploy.
# Backend: Encore Cloud has no "undo". This starts a new rollout of --sha (a commit that was already
#   live and good; any git ref, resolved to a full SHA here) with skip_tests, the same Encore API call
#   backend.yml makes, so it works when GitHub Actions is down. Database migrations are forward-only:
#   read docs/runbooks/incident.md §4 before rolling the backend back past one.
#
# Credentials are never printed or written: CLOUDFLARE_API_TOKEN and ENCORE_CLIENT_ID /
# ENCORE_CLIENT_SECRET come from Infisical `/ci` (like deploy-frontends.sh) unless already in the
# environment. The Encore OAuth client is app-wide and lives in /ci staging.
set -euo pipefail

ENCORE_APP="academorix-xt52"

# --- hidden entry point: runs INSIDE `infisical run` so the OAuth client is in the environment ---
if [[ "${1:-}" == "__encore_rollout" ]]; then
  encore_env="${2:?env}"; sha="${3:?sha}"
  : "${ENCORE_CLIENT_ID:?ENCORE_CLIENT_ID missing (Infisical /ci staging)}"
  : "${ENCORE_CLIENT_SECRET:?ENCORE_CLIENT_SECRET missing (Infisical /ci staging)}"
  api=https://api.encore.dev
  token="$(curl -fsS -X POST "$api/api/oauth/token" \
    --data-urlencode "client_id=$ENCORE_CLIENT_ID" \
    --data-urlencode "client_secret=$ENCORE_CLIENT_SECRET" | jq -r .access_token)"
  [[ -n "$token" && "$token" != null ]] || { echo "Encore OAuth token request failed" >&2; exit 1; }
  rollout="$(curl -fsS -X POST "$api/api/apps/$ENCORE_APP/envs/$encore_env/rollouts" \
    -H "Authorization: Bearer $token" -H "Content-Type: application/json" \
    -d "{\"sha\":\"$sha\",\"skip_tests\":true}" | jq -r '.data.id // .id')"
  [[ -n "$rollout" && "$rollout" != null ]] || { echo "Encore did not create a rollout" >&2; exit 1; }
  echo "rollout $rollout → https://app.encore.dev/$ENCORE_APP/envs/$encore_env/deploys/${rollout#roll_}"
  for _ in $(seq 1 240); do # tokens last 1h; cap 40 min
    r="$(curl -fsS "$api/api/apps/$ENCORE_APP/rollouts/$rollout" -H "Authorization: Bearer $token" | jq '.data // .')"
    status="$(jq -r .status <<<"$r")"; conclusion="$(jq -r .conclusion <<<"$r")"
    echo "$(date -u +%H:%M:%S) $status / $conclusion  (build $(jq -r .build.status <<<"$r"), infra $(jq -r .infra.status <<<"$r"), deploy $(jq -r .deploy.status <<<"$r"))"
    if [[ "$status" == completed ]]; then
      [[ "$conclusion" == success ]] && exit 0
      echo "Encore rollout $rollout ended: $conclusion" >&2; exit 1
    fi
    sleep 10
  done
  echo "Encore rollout $rollout still running after 40 minutes; follow it in the dashboard" >&2
  exit 1
fi

usage() { sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }

env_name="${1:-}"; [[ -n "$env_name" ]] || usage
shift
target=frontends; sha_ref=""; version=""; list=0
while (($#)); do
  case "$1" in
    backend|console|web|frontends|all) target="$1" ;;
    --sha) sha_ref="${2:?--sha needs a commit or git ref}"; shift ;;
    --version) version="${2:?--version needs a Worker version id}"; shift ;;
    --list) list=1 ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
  shift
done

root="$(git rev-parse --show-toplevel)"
case "$env_name" in
  staging) infisical_env=staging; wrangler_env=(--env staging); encore_env=staging ;;
  prod) infisical_env=prod; wrangler_env=(); encore_env=prod ;;
  *) echo "environment must be staging or prod" >&2; exit 1 ;;
esac

case "$target" in
  backend) do_backend=1; apps=() ;;
  console) do_backend=0; apps=(console) ;;
  web) do_backend=0; apps=(web) ;;
  frontends) do_backend=0; apps=(console web) ;;
  all) do_backend=1; apps=(console web) ;;
esac

if [[ -n "$version" ]] && { ((${#apps[@]} != 1)) || ((do_backend)); }; then
  echo "--version names one Worker: use it with the console or web target only" >&2; exit 1
fi

if [[ -n "$sha_ref" ]] && ((!do_backend)); then
  echo "--sha applies to the backend and all targets only" >&2; exit 1
fi

# Run a command with the Cloudflare token available: as-is when already exported, else via Infisical.
with_cloudflare() {
  if [[ -n "${CLOUDFLARE_API_TOKEN:-}" ]] || ! command -v infisical >/dev/null; then "$@"
  else infisical run --silent --env="$infisical_env" --path=/ci -- "$@"; fi
}

if ((list)); then
  for app in ${apps[@]+"${apps[@]}"}; do
    echo "== $app ($env_name): recent Worker deployments"
    (cd "$root/apps/$app" && with_cloudflare pnpm exec wrangler deployments list ${wrangler_env[@]+"${wrangler_env[@]}"})
  done
  ((do_backend)) && echo "== backend: the previous good commit is the SHA of the last green rollout (Encore dashboard → Deploys), or the commit before the bad one on main"
  exit 0
fi

full_sha=""
if ((do_backend)); then
  [[ -n "$sha_ref" ]] || { echo "the backend target needs --sha <known-good commit or git ref>" >&2; exit 1; }
  full_sha="$(git -C "$root" rev-parse --verify --quiet "$sha_ref^{commit}")" \
    || { echo "cannot resolve '$sha_ref' to a commit (git fetch first?)" >&2; exit 1; }
  command -v jq >/dev/null || { echo "jq is required for the backend rollout" >&2; exit 1; }
fi

plan="${apps[*]:-}"
((do_backend)) && plan="$plan backend@${full_sha:0:12}"
echo "rollback plan ($env_name):$plan"
if [[ "$env_name" == prod ]]; then
  read -r -p 'Rolling back PRODUCTION. Type "prod" to continue: ' answer
  [[ "$answer" == prod ]] || { echo "aborted" >&2; exit 1; }
fi

failed=0
if ((do_backend)); then
  echo "== backend: redeploying ${full_sha:0:12} to Encore $encore_env"
  if [[ -n "${ENCORE_CLIENT_ID:-}" && -n "${ENCORE_CLIENT_SECRET:-}" ]]; then
    bash "$0" __encore_rollout "$encore_env" "$full_sha" || failed=1
  else
    # The OAuth client is app-wide: it lives in /ci staging whichever environment is rolled back.
    infisical run --silent --env=staging --path=/ci -- bash "$0" __encore_rollout "$encore_env" "$full_sha" || failed=1
  fi
fi

for app in ${apps[@]+"${apps[@]}"}; do
  echo "== $app: rolling back ${version:-to the previous version}"
  (cd "$root/apps/$app" && with_cloudflare pnpm exec wrangler rollback ${version:+"$version"} \
    ${wrangler_env[@]+"${wrangler_env[@]}"} --yes --message "rollback via tools/scripts/rollback.sh") || failed=1
done

echo "== smoke"
bash "$root/tools/scripts/status-check.sh" "$env_name" || failed=1
((failed)) && echo "rollback finished with errors: see above" >&2
exit "$failed"
