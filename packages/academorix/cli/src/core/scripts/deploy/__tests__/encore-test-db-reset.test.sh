#!/usr/bin/env bash
# Proof of encore-test-db-reset.sh with a stub encore and a private lock file: it resets the test cluster only
# (`db reset --all --test`), passes a namespace when one is given, names the tenancy backfills, waits for the suite lock
# and gives up without resetting when the lock stays held, and keeps encore's failure.
#   bash packages/academorix/cli/src/core/scripts/deploy/encore-test-db-reset.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d /tmp/edr.XXXXXX); trap 'rm -rf "$work"' EXIT
fail=0; ok() { echo "ok   $*"; }; bad() { echo "FAIL $*"; fail=1; }
app="$work/services"; mkdir -p "$app/platform/tenancy/migrations"; echo '{"id": ""}' >"$app/encore.app"
printf 'CREATE TABLE a (id int);\n' >"$app/platform/tenancy/migrations/1_a.up.sql"
printf 'ALTER TABLE a ADD b int;\nUPDATE a SET b = 1;\n' >"$app/platform/tenancy/migrations/48_b.up.sql"
printf 'INSERT INTO a VALUES (2);\n' >"$app/platform/tenancy/migrations/50_c.up.sql"
cat >"$work/encore" <<EOS
#!/usr/bin/env bash
echo "stub encore \$* cwd=\$PWD"; exit \${STUB_RC:-0}
EOS
chmod +x "$work/encore"
run() { ENCORE="$work/encore" ENCORE_SUITE_LOCK="$work/lock" bash "$here/encore-test-db-reset.sh" "$app" 2>&1; }

out=$(run); rc=$?
[ "$rc" = 0 ] && echo "$out" | grep -q "stub encore db reset --all --test cwd=$app" && echo "$out" | grep -q "tenancy migrations up to 50; backfills (row writes) in 48 50" && ok "1: test cluster reset in the app folder, backfills 48 and 50 named" || bad "1: rc=$rc $out"
out=$(ENCORE_NAMESPACE=guard-x run); [ $? = 0 ] && echo "$out" | grep -q "db reset --all --test -n guard-x" && ok "2: a given namespace is passed on" || bad "2: $out"
out=$(STUB_RC=4 run); rc=$?; [ "$rc" = 1 ] && echo "$out" | grep -q "failed (exit 4)" && ok "3: encore's failure is said, exit 1" || bad "3: rc=$rc $out"
( flock 8; sleep 5 ) 8>"$work/lock" & sleep 0.5
out=$(ENCORE_SUITE_LOCK_WAIT=1 run); rc=$?
[ "$rc" = 2 ] && ! echo "$out" | grep -q "stub encore" && ok "4: a held suite lock: nothing reset, exit 2" || bad "4: rc=$rc $out"
wait
out=$(ENCORE_SUITE_LOCK_WAIT=10 run); [ $? = 0 ] && ok "5: the lock once free: reset" || bad "5: $out"
rm "$app/encore.app"; out=$(run); [ $? = 3 ] && echo "$out" | grep -q "encore.app missing" && ok "6: no Encore app: exit 3" || bad "6: $out"
[ "$fail" = 0 ] && echo "ALL PASS" || echo "FAILED"; exit "$fail"
