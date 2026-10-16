#!/usr/bin/env bash
# Probe every public surface of an environment and print one line each. Read-only (plain GETs); no
# secret, no login. Use it while triaging an alert (docs/runbooks/incident.md) and after a rollback
# or a deploy (rollback.sh calls it). The same URLs and checks are what Better Stack monitors
# (tools/scripts/betterstack.config.json).
#
#   bash tools/scripts/status-check.sh [staging|prod|all]     # default: prod
#
# Exit code 1 when any surface is not healthy.
set -uo pipefail

which_env="${1:-prod}"

# name | url | keyword that must appear in the body ("" = any 2xx is enough)
surfaces_for() {
  case "$1" in
    prod)
      cat <<'EOF'
landing|https://academorix.com/|
console|https://console.academorix.com/|
api|https://api.academorix.com/config/bootstrap?platform=web&version=1.0.0|"generatedAt"
EOF
      ;;
    staging)
      cat <<'EOF'
landing|https://staging.academorix.com/|
console|https://staging.console.academorix.com/|
api|https://staging.api.academorix.com/config/bootstrap?platform=web&version=1.0.0|"generatedAt"
EOF
      ;;
    *) echo "environment must be staging, prod or all" >&2; return 1 ;;
  esac
}

case "$which_env" in
  all) envs=(prod staging) ;;
  prod|staging) envs=("$which_env") ;;
  *) echo "usage: status-check.sh [staging|prod|all]" >&2; exit 1 ;;
esac

failed=0
body="$(mktemp)"
trap 'rm -f "$body"' EXIT

for e in "${envs[@]}"; do
  while IFS='|' read -r name url keyword; do
    [[ -n "$name" ]] || continue
    out="$(curl -sS -L --max-time 15 -o "$body" -w '%{http_code} %{time_total}' "$url" 2>&1)" || out="000 0"
    code="${out%% *}"; secs="${out##* }"
    ok=1
    [[ "$code" =~ ^2 ]] || ok=0
    if ((ok)) && [[ -n "$keyword" ]] && ! grep -q -- "$keyword" "$body"; then ok=0; code="$code (keyword missing)"; fi
    if ((ok)); then mark="ok  "; else mark="FAIL"; failed=1; fi
    printf '%s  %-8s %-7s %-22s %ss  %s\n' "$mark" "$e" "$name" "$code" "$secs" "$url"
  done < <(surfaces_for "$e")
done

exit "$failed"
