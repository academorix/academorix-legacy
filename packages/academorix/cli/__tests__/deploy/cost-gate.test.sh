#!/usr/bin/env bash
# Proof of cost-gate.sh with fake prices, a fake ledger and a stub eas: pricing by platform x resource class, the per-action limit,
# the 80% rule, Expo's own usage, single-use owner approvals (never from an agent session), failed builds charged, unpriced commands.
#   bash packages/academorix/cli/__tests__/deploy/cost-gate.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")/../../src/core/scripts/deploy" && pwd) # the script under test (Window B keeps tests in __tests__)
work=$(mktemp -d /tmp/cg.XXXXXX); trap 'rm -rf "$work"' EXIT
fail=0; ok() { echo "ok   $*"; }; bad() { echo "FAIL $*"; fail=1; }

# fake prices: none of these is Expo's real price
cat >"$work/budgets.yaml" <<'EOS'
rule:
  per_action_limit_usd: 5
  alert_at: 0.8
  approval_ttl_hours: 24
services:
  expo:
    plan: Starter
    monthly_budget_usd: 20
    included_build_credit_usd: 20
    prices:
      eas_build:
        android: { medium: 1.11, large: 2.22 }
        ios: { medium: 3.33, large: 7.77 }
EOS
cat >"$work/eas.json" <<'EOS'
{ "build": {
  "base": {},
  "production": { "extends": "base" },
  "big": { "extends": "base", "ios": { "resourceClass": "large" } },
  "loop": { "extends": "loop" }
} }
EOS
mkdir -p "$work/bin"
cat >"$work/bin/eas" <<EOS
#!/usr/bin/env bash
if [ "\$1" = account:usage ]; then [ -n "\${STUB_USAGE:-}" ] && { echo "\$STUB_USAGE"; exit 0; }; exit 1; fi
echo "stub eas \$*" >>"$work/ran"; exit \${STUB_RC:-0}
EOS
chmod +x "$work/bin/eas"

gate() {
  env -u CLAUDECODE PATH="$work/bin:$PATH" COST_GATE_BUDGETS="$work/budgets.yaml" COST_GATE_LEDGER="$work/ledger.csv" \
    COST_GATE_APPROVALS="$work/appr" COST_GATE_EAS_JSON="$work/eas.json" COST_GATE_WHO=tester \
    COST_GATE_NOW="${NOW:-2026-11-25T10:00:00Z}" ${AGENT:+CLAUDECODE=1} bash "$here/cost-gate.sh" "$@" 2>&1
}
reset() { rm -rf "$work/ledger.csv" "$work/appr" "$work/ran"; }
ran() { [ -f "$work/ran" ] && wc -l <"$work/ran" | tr -d ' ' || echo 0; }
lastrow() { tail -n 1 "$work/ledger.csv"; }
code_of() { echo "$1" | grep -o 'OK-[0-9a-f]\{8\}' | head -n 1; }

reset; out=$(gate -- eas build --platform android --profile production); rc=$?
[ "$rc" = 0 ] && [ "$(ran)" = 1 ] && echo "$out" | grep -qF 'eas build --platform android --profile production: costs $1.11 of the $20.00 left this month on expo (Starter). Approve?' \
  && lastrow | grep -q '^2026-11-25T10:00:00Z,"eas build --platform android --profile production","expo",1.11,"tester",ran,$' \
  && ok "1: android medium under the limit runs, says the sentence, logs time/action/service/cost/who" || bad "1: rc=$rc $out"

out=$(gate -- eas build -p all); rc=$?
[ "$rc" = 0 ] && echo "$out" | grep -qF 'costs $4.44 of the $18.89 left' && echo "$out" | grep -q 'ios medium \$3.33 android medium \$1.11' \
  && ok "2: --platform all adds both prices; what is left counts the ledger" || bad "2: rc=$rc $out"

reset; out=$(gate -- eas build --platform ios --profile big); rc=$?; code=$(code_of "$out")
[ "$rc" = 3 ] && [ "$(ran)" = 0 ] && [ -n "$code" ] && [ -f "$work/appr/pending/$code.json" ] && echo "$out" | grep -q 'above the \$5.00 per-action limit' \
  && lastrow | grep -q ",refused,$code$" && ok "3: ios large (\$7.77) above \$5 is refused, not run, a pending code is written and logged" || bad "3: rc=$rc $out"

out=$(AGENT=1 gate approve "$code"); rc=$?
[ "$rc" = 3 ] && echo "$out" | grep -q 'agent session cannot approve' && [ -f "$work/appr/pending/$code.json" ] \
  && ok "4: an agent session (CLAUDECODE set) cannot approve" || bad "4: rc=$rc $out"

out=$(gate approve "$code"); rc=$?
[ "$rc" = 0 ] && [ -f "$work/appr/granted/$code.json" ] && ok "5: the owner approves the code outside Claude Code" || bad "5: rc=$rc $out"

out=$(gate --approval "$code" -- eas build --platform ios --profile big --clear-cache); rc=$?
[ "$rc" = 3 ] && [ "$(ran)" = 0 ] && echo "$out" | grep -q 'different action' && ok "6: a code approves only its own action" || bad "6: rc=$rc $out"

before=$(ran); out=$(gate --approval "$code" -- eas build --platform ios --profile big); rc=$?
[ "$rc" = 0 ] && [ "$(ran)" = $((before + 1)) ] && lastrow | grep -q ",ran,$code$" && ok "7: the approved action runs once, logged with its code" || bad "7: rc=$rc $out"

out=$(gate --approval "$code" -- eas build --platform ios --profile big); rc=$?
[ "$rc" = 3 ] && echo "$out" | grep -q 'not granted (or was already used)' && ok "8: a used code does not run twice" || bad "8: rc=$rc $out"

reset; out=$(gate -- eas build --platform ios --profile big); code=$(code_of "$out"); gate approve "$code" >/dev/null
out=$(NOW=2026-11-26T10:00:01Z gate --approval "$code" -- eas build --platform ios --profile big); rc=$?
[ "$rc" = 3 ] && echo "$out" | grep -q expired && ok "9: an approval expires after approval_ttl_hours" || bad "9: rc=$rc $out"

reset; { echo "time,action,service,cost,who,outcome,approval"
  for i in 1 2 3 4; do echo "2026-11-0${i}T09:00:00Z,\"eas build x\",\"expo\",4.00,\"a\",ran,"; done
  echo "2026-10-30T09:00:00Z,\"eas build x\",\"expo\",9.00,\"a\",ran,"
  echo "2026-11-05T09:00:00Z,\"eas build x\",\"expo\",9.00,\"a\",refused,OK-00000000"; } >"$work/ledger.csv"
out=$(gate -- eas build --platform android); rc=$?
[ "$rc" = 3 ] && [ "$(ran)" = 0 ] && echo "$out" | grep -q '80% rule' && echo "$out" | grep -qF 'costs $1.11 of the $4.00 left' \
  && ok "10: past 80% of the month every action asks; last month and refused rows do not count" || bad "10: rc=$rc $out"

reset; out=$(STUB_USAGE='{"builds":{"plan":{"percentUsed":90},"overage":{"costCents":0}}}' gate -- eas build --platform android); rc=$?
[ "$rc" = 3 ] && echo "$out" | grep -q 'Expo usage \$18.00, ledger \$0.00' && ok "11: Expo's own usage (90% of the credit) counts when it is higher than the ledger" || bad "11: rc=$rc $out"

reset; out=$(STUB_RC=4 gate -- eas build --platform android); rc=$?
[ "$rc" = 4 ] && lastrow | grep -q ',1.11,"tester",failed,$' && ok "12: a failed build keeps its exit code and is logged as charged" || bad "12: rc=$rc $out"
out=$(gate -- eas build --platform android); echo "$out" | grep -qF '$18.89 left' && ok "13: the failed build counts against the month" || bad "13: $out"

reset; out=$(gate -- eas build --platform ios --profile big --local); rc=$?
[ "$rc" = 0 ] && lastrow | grep -q ',0.00,"tester",ran,$' && ok "14: a --local build is free and runs" || bad "14: rc=$rc $out"

reset; out=$(gate -- gcloud sql instances create x); rc=$?
[ "$rc" = 3 ] && echo "$out" | grep -q 'no price is known' && lastrow | grep -q '"unpriced",0.00' && ok "15: an unpriced command is refused" || bad "15: rc=$rc $out"

reset; out=$(gate quote -- eas build --platform ios --profile big); rc=$?
[ "$rc" = 0 ] && [ "$(ran)" = 0 ] && lastrow | grep -q ',quoted,$' && ok "16: quote prices without running" || bad "16: rc=$rc $out"

out=$(gate --dry-run -- eas build --platform android); rc=$?
[ "$rc" = 0 ] && [ "$(ran)" = 0 ] && lastrow | grep -q ',dry-run,$' && ok "17: --dry-run checks the rule without running" || bad "17: rc=$rc $out"

out=$(gate -- eas build --profile production); rc=$?
[ "$rc" = 2 ] && echo "$out" | grep -q 'without --platform' && ok "18: no --platform: refuses to guess" || bad "18: rc=$rc $out"
out=$(gate -- eas build --platform ios --profile loop); rc=$?
[ "$rc" = 0 ] && echo "$out" | grep -q 'ios medium' && ok "19: an extends loop falls back to medium instead of hanging" || bad "19: rc=$rc $out"

[ "$fail" = 0 ] && echo "ALL PASS" || echo "FAILED"; exit "$fail"
