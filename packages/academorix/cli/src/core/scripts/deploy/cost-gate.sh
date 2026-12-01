#!/usr/bin/env bash
# Cost gate: wraps a paid command, prices it, asks the owner when the rule says so, and logs every action.
#
#   packages/academorix/cli/src/core/scripts/deploy/cost-gate.sh [--who NAME] [--approval CODE] [--dry-run] -- eas build --platform ios --profile production
#   packages/academorix/cli/src/core/scripts/deploy/cost-gate.sh quote -- eas build --platform all       # price and question only; runs nothing, logs "quoted"
#   packages/academorix/cli/src/core/scripts/deploy/cost-gate.sh approve CODE                            # the OWNER, in the Build Box session; refused inside Claude Code
#
# The rule (budgets.yaml `rule`): an action above `per_action_limit_usd`, or any action once the service passed `alert_at` of its
# monthly budget (or one that would take it past the budget), needs the owner's yes, asked as
#   "<action>: costs $X of the $Y left this month on <service> (<plan>). Approve?"
# A refusal writes a pending request and prints its code. The owner approves that code; the code then runs that exact action once,
# up to the approved cost, within `approval_ttl_hours`.
#
# Priced today: `eas build` (platform x resource class from eas.json; `--local` is free). Anything else is refused as unpriced
# until a price is added to budgets.yaml, unless the owner approves it.
# Spent this month: the larger of the ledger and Expo's own usage (`eas account:usage --json`, when eas is installed and signed in;
# the gate never reads a token, it only runs eas). Failed builds are logged as charged (Expo charges them; a build cancelled
# before work started is free, which the gate cannot see).
#
# Files (environment overrides, for tests): COST_GATE_BUDGETS (/work/finance/budgets.yaml), COST_GATE_LEDGER
# (/work/finance/ledger.csv), COST_GATE_APPROVALS (/work/finance/approvals), COST_GATE_EAS_JSON (eas.json; default ./eas.json,
# else apps/academorix/mobile/eas.json in the repo), COST_GATE_EXPO_USAGE (auto | off), COST_GATE_NOW (ISO time, tests only).
# Exit: the wrapped command's code when it ran; 3 when the owner's yes is needed; 2 for a usage or configuration error.
set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
budgets=${COST_GATE_BUDGETS:-/work/finance/budgets.yaml}
ledger=${COST_GATE_LEDGER:-/work/finance/ledger.csv}
approvals=${COST_GATE_APPROVALS:-/work/finance/approvals}
eas_bin=${COST_GATE_EAS_BIN:-eas}

die() { echo "cost-gate: $*" >&2; exit 2; }
now_iso() { if [ -n "${COST_GATE_NOW:-}" ]; then echo "$COST_GATE_NOW"; else date -u +%Y-%m-%dT%H:%M:%SZ; fi; }
epoch_of() { date -u -d "$1" +%s; }
money() { awk -v v="$1" 'BEGIN { printf "%.2f", v + 0 }'; }
csv() { local s=${1//\"/\"\"}; printf '"%s"' "$s"; }

# --- budgets: YAML (through the repo's `yaml` package) or JSON, read once into $cfg -------------------------------------------
[ -f "$budgets" ] || die "no budgets file at $budgets"
case "$budgets" in
  *.json) cfg=$(cat "$budgets") ;;
  *) cfg=$(node -e '
const { createRequire } = require("module");
const Y = createRequire(process.argv[1])("yaml");
process.stdout.write(JSON.stringify(Y.parse(require("fs").readFileSync(process.argv[2], "utf8"))));
' "$repo/" "$budgets") || die "cannot read $budgets" ;;
esac
conf() { jq -r "$1 // empty" <<<"$cfg"; }

limit=$(conf '.rule.per_action_limit_usd'); alert=$(conf '.rule.alert_at'); ttl=$(conf '.rule.approval_ttl_hours')
[ -n "$limit" ] && [ -n "$alert" ] || die "budgets file lacks rule.per_action_limit_usd / rule.alert_at"
ttl=${ttl:-24}

# --- the approve subcommand (the owner only) --------------------------------------------------------------------------------------
if [ "${1:-}" = approve ]; then
  code=${2:-}; [ -n "$code" ] || die "usage: cost-gate.sh approve CODE"
  [[ "$code" =~ ^OK-[0-9a-f]{8}$ ]] || die "not an approval code: $code"
  if [ -n "${CLAUDECODE:-}" ]; then
    echo "cost-gate: an agent session cannot approve. The owner approves in the Build Box session." >&2; exit 3
  fi
  req="$approvals/pending/$code.json"; [ -f "$req" ] || die "no pending request $code"
  jq -r '"Approving: \(.question)"' "$req"
  mkdir -p "$approvals/granted"
  jq --arg by "${COST_GATE_WHO:-${USER:-owner}}" --arg at "$(now_iso)" '. + {approved_by: $by, approved_at: $at}' "$req" \
    >"$approvals/granted/$code.json" && rm -f "$req"
  echo "Approved $code. It runs that action once, up to \$$(jq -r .cost "$approvals/granted/$code.json"), within ${ttl} h."
  exit 0
fi

# --- options -----------------------------------------------------------------------------------------------------------------------
mode=run; who=${COST_GATE_WHO:-${BOX_LANE:-${USER:-unknown}}}; approval=""
[ "${1:-}" = quote ] && { mode=quote; shift; }
while [ $# -gt 0 ]; do
  case "$1" in
    --who) who=${2:?}; shift 2 ;;
    --approval) approval=${2:?}; shift 2 ;;
    --dry-run) mode=dry-run; shift ;;
    --) shift; break ;;
    *) die "unknown option $1 (put the paid command after --)" ;;
  esac
done
[ $# -gt 0 ] || die "no command given (usage: cost-gate.sh [--who NAME] [--approval CODE] [--dry-run] -- <command>)"
action="$*"; cmd=("$@")

# --- price the command -------------------------------------------------------------------------------------------------------------
service=""; cost=""; detail=""
eas_json() {
  if [ -n "${COST_GATE_EAS_JSON:-}" ]; then echo "$COST_GATE_EAS_JSON"
  elif [ -f eas.json ]; then echo "$PWD/eas.json"
  else echo "$repo/apps/academorix/mobile/eas.json"; fi
}
# resource class of a profile for a platform, following `extends`; EAS's default is medium
resource_class() {
  local file=$1 profile=$2 platform=$3
  jq -r --arg p "$profile" --arg os "$platform" '
    def rc($n; $seen): .build[$n] as $b
      | if $b == null or ($seen | index($n)) then null
        else ($b[$os].resourceClass // $b.resourceClass // (if $b.extends then rc($b.extends; $seen + [$n]) else null end)) end;
    rc($p; []) // "medium"' "$file"
}
size_of() { case "$1" in *large*) echo large ;; *) echo medium ;; esac; }

if [ "$(basename "$1")" = eas ] && [ "${2:-}" = build ]; then
  service=expo; platform=""; profile=production; local_build=0
  set -- "${@:3}"
  while [ $# -gt 0 ]; do
    case "$1" in
      -p|--platform) platform=${2:-}; shift 2 ;;
      --platform=*) platform=${1#*=}; shift ;;
      -e|--profile) profile=${2:-}; shift 2 ;;
      --profile=*) profile=${1#*=}; shift ;;
      --local) local_build=1; shift ;;
      *) shift ;;
    esac
  done
  [ -n "$platform" ] || die "eas build without --platform: give ios, android or all so the gate can price it"
  case "$platform" in all) platforms="ios android" ;; ios|android) platforms=$platform ;; *) die "unknown platform $platform" ;; esac
  ej=$(eas_json); [ -f "$ej" ] || die "no eas.json at $ej (set COST_GATE_EAS_JSON)"
  jq -e --arg p "$profile" '.build[$p]' "$ej" >/dev/null || die "profile $profile not in $ej"
  cost=0; parts=()
  for os in $platforms; do
    size=$(size_of "$(resource_class "$ej" "$profile" "$os")")
    if [ "$local_build" = 1 ]; then p=0; else
      p=$(conf ".services.expo.prices.eas_build.$os.$size"); [ -n "$p" ] || die "no price for eas_build.$os.$size in $budgets"
    fi
    cost=$(awk -v a="$cost" -v b="$p" 'BEGIN { print a + b }'); parts+=("$os $size \$$(money "$p")")
  done
  detail="profile $profile: ${parts[*]}"; [ "$local_build" = 1 ] && detail="$detail (local build, free)"
fi

plan=""; budget=""
if [ -n "$service" ]; then
  plan=$(conf ".services.$service.plan"); budget=$(conf ".services.$service.monthly_budget_usd")
  [ -n "$budget" ] || die "no monthly_budget_usd for $service in $budgets"
fi

# --- spent this month: ledger, and Expo's own usage when it can be read ------------------------------------------------------------
month=$(now_iso | cut -c1-7)
ledger_spent=0
if [ -n "$service" ] && [ -f "$ledger" ]; then
  # columns: time,action,service,cost,who,outcome,approval ; charged outcomes only
  ledger_spent=$(python3 -I -c '
import csv, sys
t = 0.0
for r in csv.DictReader(open(sys.argv[1], newline="")):
    if r["time"].startswith(sys.argv[2]) and r["service"] == sys.argv[3] and r["outcome"] in ("ran", "failed"):
        t += float(r["cost"] or 0)
print(t)' "$ledger" "$month" "$service")
fi
spent=$ledger_spent; spent_src="ledger"
if [ "$service" = expo ] && [ "${COST_GATE_EXPO_USAGE:-auto}" = auto ] && command -v "$eas_bin" >/dev/null 2>&1; then
  usage=$(timeout 60 "$eas_bin" account:usage --json --non-interactive 2>/dev/null) || usage=""
  pct=$(jq -r '.builds.plan.percentUsed // empty' <<<"$usage" 2>/dev/null)
  if [ -n "$pct" ]; then
    credit=$(conf '.services.expo.included_build_credit_usd'); credit=${credit:-0}
    over=$(jq -r '.builds.overage.costCents // 0' <<<"$usage")
    expo_spent=$(awk -v c="$credit" -v p="$pct" -v o="$over" 'BEGIN { if (p > 100) p = 100; print c * p / 100 + o / 100 }')
    if awk -v a="$expo_spent" -v b="$ledger_spent" 'BEGIN { exit !(a > b) }'; then spent=$expo_spent; spent_src="Expo usage"; fi
    spent_src="$spent_src (Expo usage \$$(money "$expo_spent"), ledger \$$(money "$ledger_spent"))"
  fi
fi

log() { # outcome approval-code
  mkdir -p "$(dirname "$ledger")"
  (
    flock 9
    [ -s "$ledger" ] || echo "time,action,service,cost,who,outcome,approval" >"$ledger"
    printf '%s,%s,%s,%s,%s,%s,%s\n' "$(now_iso)" "$(csv "$action")" "$(csv "${service:-unpriced}")" "$(money "${cost:-0}")" \
      "$(csv "$who")" "$1" "${2:-}" >>"$ledger"
  ) 9>>"$ledger.lock"
}

# --- the rule ----------------------------------------------------------------------------------------------------------------------
reasons=()
if [ -z "$service" ]; then
  reasons+=("no price is known for this command (add it to budgets.yaml)")
  question="$action: costs an unknown amount (no price in budgets.yaml). Approve?"
else
  left=$(awk -v b="$budget" -v s="$spent" 'BEGIN { l = b - s; print (l < 0 ? 0 : l) }')
  question="$action: costs \$$(money "$cost") of the \$$(money "$left") left this month on $service${plan:+ ($plan)}. Approve?"
  awk -v c="$cost" -v l="$limit" 'BEGIN { exit !(c > l) }' && reasons+=("above the \$$(money "$limit") per-action limit")
  awk -v s="$spent" -v b="$budget" -v a="$alert" 'BEGIN { exit !(s >= a * b) }' \
    && reasons+=("$service already used \$$(money "$spent") of its \$$(money "$budget") month (80% rule)")
  awk -v s="$spent" -v c="$cost" -v b="$budget" 'BEGIN { exit !(s + c > b) }' && reasons+=("it would pass the month's budget")
fi

echo "cost-gate: $question"
[ -n "$detail" ] && echo "cost-gate: priced as $detail; spent this month from $spent_src"

if [ "$mode" = quote ]; then log quoted; exit 0; fi

used_code=""
if [ ${#reasons[@]} -gt 0 ]; then
  if [ -n "$approval" ]; then
    g="$approvals/granted/$approval.json"
    [ -f "$g" ] || { echo "cost-gate: approval $approval is not granted (or was already used)" >&2; log refused "$approval"; exit 3; }
    [ "$(jq -r .action "$g")" = "$action" ] || { echo "cost-gate: approval $approval was for a different action" >&2; log refused "$approval"; exit 3; }
    awk -v c="${cost:-0}" -v a="$(jq -r .cost "$g")" 'BEGIN { exit !(c <= a + 0.000001) }' \
      || { echo "cost-gate: this costs more than approval $approval allows" >&2; log refused "$approval"; exit 3; }
    exp=$(jq -r .expires "$g")
    [ "$(epoch_of "$(now_iso)")" -le "$(epoch_of "$exp")" ] || { echo "cost-gate: approval $approval expired at $exp" >&2; log refused "$approval"; exit 3; }
    mkdir -p "$approvals/used"; mv "$g" "$approvals/used/$approval.json"
    used_code=$approval
    echo "cost-gate: owner's approval $approval used (once)."
  else
    printf 'cost-gate: needs the owner'"'"'s yes: %s\n' "$(IFS=';'; echo "${reasons[*]}" | sed 's/;/; /g')"
    code="OK-$(printf '%s|%s|%s|%s' "$action" "$cost" "$(now_iso)" "$RANDOM$RANDOM" | sha256sum | cut -c1-8)"
    mkdir -p "$approvals/pending"
    jq -n --arg code "$code" --arg action "$action" --arg service "${service:-unpriced}" --arg cost "$(money "${cost:-0}")" \
      --arg q "$question" --arg who "$who" --arg at "$(now_iso)" \
      --arg exp "$(date -u -d "@$(( $(epoch_of "$(now_iso)") + ttl * 3600 ))" +%Y-%m-%dT%H:%M:%SZ)" \
      '{code: $code, action: $action, service: $service, cost: ($cost | tonumber), question: $q, asked_by: $who, asked_at: $at, expires: $exp}' \
      >"$approvals/pending/$code.json"
    echo "cost-gate: refused. Owner: to approve, run in the Build Box session:  packages/academorix/cli/src/core/scripts/deploy/cost-gate.sh approve $code"
    echo "cost-gate: then re-run with:  --approval $code"
    log refused "$code"
    exit 3
  fi
fi

if [ "$mode" = dry-run ]; then log dry-run "$used_code"; echo "cost-gate: dry run, not started."; exit 0; fi

"${cmd[@]}"; rc=$?
if [ "$rc" = 0 ]; then log ran "$used_code"; else log failed "$used_code"; fi
exit "$rc"
