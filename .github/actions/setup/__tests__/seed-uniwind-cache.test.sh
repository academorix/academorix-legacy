#!/usr/bin/env bash
# Proof of seed-uniwind-cache.sh with a stub gh: it downloads into a temp folder and moves the files in with the .tgz last, leaves
# an existing copy alone, and says so when the release is missing.
#   bash .github/actions/setup/__tests__/seed-uniwind-cache.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d /tmp/su.XXXXXX); trap 'rm -rf "$work"' EXIT
fail=0; ok() { echo "ok   $*"; }; bad() { echo "FAIL $*"; fail=1; }
export HOME="$work/home" GITHUB_REPOSITORY=o/r UNIWIND_VERSION=9.9.9 GH_TOKEN=x; mkdir -p "$HOME"
cat >"$work/gh" <<EOS
#!/usr/bin/env bash
# release download <tag> --repo R --pattern P --dir D
[ "\${STUB_NO_RELEASE:-}" = 1 ] && { echo "release not found" >&2; exit 1; }
d=""; while [ \$# -gt 0 ]; do [ "\$1" = --dir ] && d=\$2; shift; done
echo "TARBALL" >"\$d/uniwind-pro-9.9.9.tgz"; echo "sha" >"\$d/uniwind-pro-9.9.9.tgz.sha256"
EOS
chmod +x "$work/gh"; export GH="$work/gh"
out=$(bash "$here/seed-uniwind-cache.sh" 2>&1); rc=$?
d="$HOME/.uniwind/cache/pro/9.9.9"
[ "$rc" = 0 ] && [ -f "$d/uniwind-pro-9.9.9.tgz" ] && [ -f "$d/uniwind-pro-9.9.9.tgz.sha256" ] && echo "$out" | grep -q "seeded" && ok "1: both files moved into the user's cache folder, seeded" || bad "1: rc=$rc $out $(ls "$d" 2>&1)"
ls "$HOME/.uniwind/cache/pro" | grep -q "\.dl\." && bad "2: a temporary download folder was left behind" || ok "2: no temporary download folder left"
echo "KEEP" >"$d/uniwind-pro-9.9.9.tgz"
out=$(bash "$here/seed-uniwind-cache.sh" 2>&1); [ "$(cat "$d/uniwind-pro-9.9.9.tgz")" = KEEP ] && echo "$out" | grep -q "already in" && ok "3: an existing copy is left alone" || bad "3: $out"
rm -rf "$HOME/.uniwind"; out=$(STUB_NO_RELEASE=1 bash "$here/seed-uniwind-cache.sh" 2>&1); [ $? = 0 ] && echo "$out" | grep -q "::notice::No ci-cache-uniwind-pro-9.9.9 release" && ok "4: no release: a notice, exit 0, the installer will download" || bad "4: $out"
[ "$fail" = 0 ] && echo "ALL PASS" || echo "FAILED"; exit "$fail"
