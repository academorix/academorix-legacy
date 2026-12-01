#!/usr/bin/env bash
# Proof of own-namespace.sh with a stub `encore` and `docker`: `start` creates and switches to a namespace of this run and
# job; `stop` removes only the containers named sqldb-<this app's local id>-*-<this job's namespace id> (another job's
# namespace, another app's local id, the default namespace and other names stay), then deletes the namespace.
#   bash .github/actions/encore-cli/__tests__/own-namespace.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d /tmp/on.XXXXXX)
trap 'rm -rf "$work"' EXIT
fail=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; fail=1; }
mkdir -p "$work/app/.encore"; echo '{"local_id":"t3uka","tutorial":""}' >"$work/app/.encore/manifest.json"
: >"$work/ns"; echo "default dbdef0 yes" >"$work/ns"
cat >"$work/encore" <<EOS
#!/usr/bin/env bash
ns="$work/ns"; calls="$work/calls"
echo "\$*" >>"\$calls"
case "\$1 \$2" in
  "namespace create") grep -q "^\$3 " "\$ns" && { echo "namespace \$3 already exists"; exit 1; }; echo "\$3 dbnew1 no" >>"\$ns" ;;
  "namespace switch") grep -q "^\$3 " "\$ns" || exit 1 ;;
  "namespace list") (echo "NAME ID ACTIVE"; cat "\$ns") ;;
  "namespace delete") grep -v "^\$3 " "\$ns" >"\$ns.n"; mv "\$ns.n" "\$ns" ;;
esac
EOS
cat >"$work/docker" <<EOS
#!/usr/bin/env bash
case "\$1" in
  ps) cat "$work/containers" | awk '{print \$1" "\$2}' ;;
  rm) shift; shift; shift; echo "\$1" >>"$work/removed" ;;
esac
EOS
chmod +x "$work/encore" "$work/docker"
cat >"$work/containers" <<'C'
c1 sqldb-t3uka-test-ci-77-1-shard3-dbnew1
c2 sqldb-t3uka-test-ci-77-1-shard4-dbother
c3 sqldb-t3uka-test-default-dbdef0
c4 sqldb-abcde-test-ci-77-1-shard3-dbnew1
c5 other-container
C
export ENCORE="$work/encore" DOCKER="$work/docker" GITHUB_RUN_ID=77 GITHUB_RUN_ATTEMPT=1 GITHUB_ENV="$work/env"
out=$(bash "$here/own-namespace.sh" start Shard3 "$work/app" 2>&1); rc=$?
[ "$rc" = 0 ] && grep -q "^ci-77-1-shard3 dbnew1" "$work/ns" && grep -q "namespace switch ci-77-1-shard3" "$work/calls" && ok "1: start created and switched to ci-77-1-shard3 (lower case, run and attempt in the name)" || bad "1: rc=$rc $out"
grep -q "ENCORE_JOB_NAMESPACE=ci-77-1-shard3" "$work/env" && ok "2: the name is exported to the job's environment" || bad "2: $(cat "$work/env" 2>/dev/null)"
out=$(bash "$here/own-namespace.sh" start Shard3 "$work/app" 2>&1); [ $? = 0 ] && ok "3: a second start (a retry) is fine: 'already exists' is not an error" || bad "3: $out"
out=$(bash "$here/own-namespace.sh" stop "$work/app" 2>&1); rc=$?
[ "$rc" = 0 ] && [ "$(cat "$work/removed" 2>/dev/null | tr '\n' ' ')" = "c1 " ] && ok "4: stop removed only c1 (this app, this namespace's id); another job's, the default one, another app's and other names stay" || bad "4: rc=$rc removed=$(cat "$work/removed" 2>/dev/null) $out"
grep -q "^ci-77-1-shard3 " "$work/ns" && bad "5: the namespace is still there" || ok "5: the job's namespace was deleted; the default one is kept"
grep -q "^default " "$work/ns" && grep -q "namespace switch default" "$work/calls" && ok "6: the active namespace went back to default before the delete" || bad "6: $(cat "$work/calls")"
out=$(bash "$here/own-namespace.sh" stop "$work/app" 2>&1); [ $? = 0 ] && echo "$out" | grep -q "nothing to remove" && ok "7: a second stop (no namespace recorded) removes nothing and exits 0" || bad "7: $out"
out=$(DOCKER=/nonexistent/docker bash "$here/own-namespace.sh" start X "$work/app" 2>&1 && DOCKER=/nonexistent/docker bash "$here/own-namespace.sh" stop "$work/app" 2>&1); [ $? = 0 ] && ok "8: without docker, start and stop still exit 0 (a warning, nothing removed)" || bad "8: $out"
# A job that created its namespace itself (the full-checks pilot) names it to `stop`: only its own container goes.
echo "ci-88-1-pilot dbpil1 no" >>"$work/ns"
printf '%s\n' "c6 sqldb-t3uka-test-ci-88-1-pilot-dbpil1" "c7 sqldb-t3uka-test-ci-88-2-pilot-dbpil2" "c8 sqldb-abcde-test-ci-88-1-pilot-dbpil1" >"$work/containers"
: >"$work/removed"
out=$(bash "$here/own-namespace.sh" stop "$work/app" ci-88-1-pilot 2>&1); rc=$?
[ "$rc" = 0 ] && [ "$(tr '\n' ' ' <"$work/removed")" = "c6 " ] && ok "9: stop with a named namespace removed only c6 (this app, that namespace's id); the next attempt's, another app's stay" || bad "9: rc=$rc removed=$(cat "$work/removed") $out"
grep -q "^ci-88-1-pilot " "$work/ns" && bad "10: the named namespace is still there" || ok "10: the named namespace was deleted"
[ "$fail" = 0 ] && echo "ALL PASS" || echo "FAILED"
exit "$fail"
