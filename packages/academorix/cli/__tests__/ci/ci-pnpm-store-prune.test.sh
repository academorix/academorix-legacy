#!/usr/bin/env bash
# Proof of ci-pnpm-store-prune.sh with a stub pnpm: it prints the disk figure before and after, passes the store folder to
# pnpm through PNPM_CONFIG_STORE_DIR, and keeps pnpm's exit code.
#   bash packages/academorix/cli/__tests__/ci/ci-pnpm-store-prune.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")/../../src/core/scripts/ci" && pwd) # the script under test (Window B keeps tests in __tests__)
work=$(mktemp -d /tmp/ps.XXXXXX); trap 'rm -rf "$work"' EXIT
fail=0; ok() { echo "ok   $*"; }; bad() { echo "FAIL $*"; fail=1; }
mkdir -p "$work/store"; head -c 100000 /dev/zero >"$work/store/blob"
cat >"$work/pnpm" <<EOS
#!/usr/bin/env bash
echo "stub pnpm \$* store=\$PNPM_CONFIG_STORE_DIR"; rm -f "$work/store/blob"; exit \${STUB_RC:-0}
EOS
chmod +x "$work/pnpm"
out=$(PNPM="$work/pnpm" bash "$here/ci-pnpm-store-prune.sh" "$work/store" 2>&1); rc=$?
[ "$rc" = 0 ] && echo "$out" | grep -q "before: store .*filesystem free" && echo "$out" | grep -q "after: store .*filesystem free" && echo "$out" | grep -q "stub pnpm store prune store=$work/store" && ok "1: figures before and after, the store handed to pnpm, exit 0" || bad "1: rc=$rc $out"
out=$(STUB_RC=3 PNPM="$work/pnpm" bash "$here/ci-pnpm-store-prune.sh" "$work/store" 2>&1); rc=$?
[ "$rc" = 3 ] && echo "$out" | grep -q "prune failed (exit 3)" && ok "2: pnpm's exit code is kept and a failure is said" || bad "2: rc=$rc $out"
out=$(PNPM="$work/pnpm" bash "$here/ci-pnpm-store-prune.sh" "$work/nope" 2>&1); [ $? = 0 ] && echo "$out" | grep -q "no store folder" && ok "3: no store folder: says so, exit 0" || bad "3: $out"
[ "$fail" = 0 ] && echo "ALL PASS" || echo "FAILED"; exit "$fail"
