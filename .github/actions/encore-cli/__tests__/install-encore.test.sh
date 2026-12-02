#!/usr/bin/env bash
# Proof of install-encore.sh with a stub installer: one install per version and machine, reused afterwards, two jobs at the same
# moment install once, a failing installer leaves nothing half-written, the folder is outside the job's temp folder.
#   bash .github/actions/encore-cli/__tests__/install-encore.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d /tmp/ie.XXXXXX); trap 'rm -rf "$work"' EXIT
fail=0; ok() { echo "ok   $*"; }; bad() { echo "FAIL $*"; fail=1; }
export ENCORE_CI_INSTALL_ROOT="$work/root"
# the stub installer: installs into $ENCORE_INSTALL a bin/encore that reports the version, and counts its runs
cat >"$work/installer.sh" <<EOS
echo run >>"$work/installer.runs"; sleep \${STUB_SLOW:-0}
[ "\${STUB_FAIL:-}" = 1 ] && { mkdir -p "\$ENCORE_INSTALL/bin"; echo partial >"\$ENCORE_INSTALL/bin/junk"; exit 1; }
mkdir -p "\$ENCORE_INSTALL/bin"
printf '#!/usr/bin/env bash\necho "encore version v%s"\n' "\${STUB_REPORT:-\$ENCORE_CI_VERSION}" >"\$ENCORE_INSTALL/bin/encore"; chmod +x "\$ENCORE_INSTALL/bin/encore"
EOS
export ENCORE_CI_INSTALLER="bash $work/installer.sh"
genv="$work/ghenv"; gpath="$work/ghpath"; : >"$genv"; : >"$gpath"; export GITHUB_ENV="$genv" GITHUB_PATH="$gpath"
runs() { wc -l <"$work/installer.runs" 2>/dev/null || echo 0; }

out=$(bash "$here/install-encore.sh" 1.2.3 2>&1); rc=$?
[ "$rc" = 0 ] && [ "$(runs)" = 1 ] && echo "$out" | grep -q "Encore 1.2.3 installed at $work/root/1.2.3" && grep -q "ENCORE_INSTALL=$work/root/1.2.3" "$genv" && grep -q "$work/root/1.2.3/bin" "$gpath" && ok "1: first job installs into <root>/<version>, hands ENCORE_INSTALL and PATH on" || bad "1: rc=$rc runs=$(runs) $out"
out=$(bash "$here/install-encore.sh" 1.2.3 2>&1); [ "$(runs)" = 1 ] && echo "$out" | grep -q "reused" && ok "2: the second job reuses it (the installer did not run again)" || bad "2: runs=$(runs) $out"
rm -f "$work/installer.runs"; rm -rf "$work/root/2.0.0"
for i in 1 2 3 4; do (STUB_SLOW=2 bash "$here/install-encore.sh" 2.0.0 >"$work/c$i.out" 2>&1; echo $? >"$work/c$i.rc") & done; wait
allok=1; for i in 1 2 3 4; do [ "$(cat "$work/c$i.rc")" = 0 ] || allok=0; done
[ "$allok" = 1 ] && [ "$(runs)" = 1 ] && "$work/root/2.0.0/bin/encore" version | grep -q v2.0.0 && ok "3: four jobs at the same moment: one install, all succeeded, the install is complete" || bad "3: ok=$allok runs=$(runs)"
# a folder under the version's name that reports another version is replaced
rm -f "$work/installer.runs"; printf '#!/usr/bin/env bash\necho "encore version v9.9.9"\n' >"$work/root/1.2.3/bin/encore"
out=$(bash "$here/install-encore.sh" 1.2.3 2>&1); [ "$(runs)" = 1 ] && "$work/root/1.2.3/bin/encore" version | grep -q v1.2.3 && ok "4: a folder that reports another version was reinstalled" || bad "4: runs=$(runs) $out"
# a failing installer: exit 1, nothing half-written under the version's name or as a temp folder
out=$(STUB_FAIL=1 bash "$here/install-encore.sh" 3.0.0 2>&1); rc=$?
[ "$rc" != 0 ] && [ ! -e "$work/root/3.0.0" ] && [ -z "$(ls -A "$work/root" | grep '^\.tmp-3.0.0' || true)" ] && echo "$out" | grep -q "could not be installed" && ok "5: a failing installer exits 1 and leaves nothing behind" || bad "5: rc=$rc $(ls -A "$work/root") $out"
# an installer that installs the wrong version is refused
out=$(STUB_REPORT=0.0.1 bash "$here/install-encore.sh" 4.0.0 2>&1); rc=$?
[ "$rc" != 0 ] && [ ! -e "$work/root/4.0.0" ] && ok "6: an install that does not report the pinned version is refused" || bad "6: rc=$rc $out"
# the default root is the user's home, not a temp folder
out=$(env -u ENCORE_CI_INSTALL_ROOT HOME="$work/home" bash "$here/install-encore.sh" 5.0.0 2>&1); [ -x "$work/home/.encore-ci/5.0.0/bin/encore" ] && ok "7: with no root given the install goes to \$HOME/.encore-ci/<version>" || bad "7: $out $(ls -A "$work/home" 2>&1)"
[ "$fail" = 0 ] && echo "ALL PASS" || echo "FAILED"; exit "$fail"
