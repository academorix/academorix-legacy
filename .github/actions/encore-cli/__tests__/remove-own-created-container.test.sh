#!/usr/bin/env bash
# Proof of remove-own-created-container.sh with a stub `docker` and a manifest: only a created container named
# sqldb-<this app's local id>-* is removed; another app's, a running one, a stopped one and another name are left alone.
#   bash .github/actions/encore-cli/__tests__/remove-own-created-container.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d /tmp/oc.XXXXXX)
trap 'rm -rf "$work"' EXIT
fail=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; fail=1; }
mkdir -p "$work/app/.encore"; echo '{"local_id":"t3uka","tutorial":""}' >"$work/app/.encore/manifest.json"
cat >"$work/db" <<DB
c1|sqldb-t3uka-test-default-n1|created
c2|sqldb-t3uka-test-default-n2|running
c3|sqldb-t3uka-test-default-n3|exited
c4|sqldb-abcde-test-default-n4|created
c5|other|created
c6|sqldb-t3ukb-test-default-n6|created
DB
cat >"$work/docker" <<EOS
#!/usr/bin/env bash
db="$work/db"
case "\$1" in
  ps) awk -F'|' '\$3=="created" && \$2 ~ /^sqldb-t3uka-/ {print \$1" "\$2}' "\$db" ;;
  inspect) awk -F'|' -v i="\$4" '\$1==i {print \$3}' "\$db" ;;
  rm) shift; shift; echo "\$1" >>"$work/removed" ;;
esac
EOS
chmod +x "$work/docker"
export DOCKER="$work/docker"
out=$(bash "$here/remove-own-created-container.sh" "$work/app" 2>&1); rc=$?
[ "$rc" = 0 ] && [ "$(sort "$work/removed" | tr '\n' ' ')" = "c1 " ] && ok "1: only this app's created container (c1) was removed; running, stopped, other apps and other names stay" || bad "1: rc=$rc removed=$(cat "$work/removed" 2>/dev/null) $out"
echo "$out" | grep -q "app t3uka: removed 1 never-started" && ok "2: it says which app and how many" || bad "2: $out"
out=$(bash "$here/remove-own-created-container.sh" "$work/none" 2>&1); [ $? = 0 ] && echo "$out" | grep -q "no .*manifest.json yet" && ok "3: without a manifest (no local id yet) nothing is removed, exit 0" || bad "3: $out"
out=$(DOCKER=/nonexistent/docker bash "$here/remove-own-created-container.sh" "$work/app" 2>&1); [ $? = 0 ] && echo "$out" | grep -q "docker is missing" && ok "4: without docker it warns and exits 0" || bad "4: $out"
[ "$fail" = 0 ] && echo "ALL PASS" || echo "FAILED"
exit "$fail"
