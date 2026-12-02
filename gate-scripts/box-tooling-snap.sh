#!/usr/bin/env bash
# Snapshot the box tooling + Lukas's state ledgers onto the hub's orphan branch `box-tooling` (CTO 2 Dec, replaces
# ACA-3149 "box images in a second account"). Never merged into development. Values are stripped from box.conf;
# instance.env and anything under /work/state/deploy are left out. gitleaks must pass before the commit is made.
set -u
export PATH=$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH
STAMP=$(date -u +%Y%m%dT%H%MZ); H=/work/git/academorix.git; D=/work/tmp/lukas/box-tooling-snap-$STAMP   # new dir each run, nothing deleted
mkdir -p $D/opt-box $D/etc-academorix-build-box $D/state $D/gate-scripts
cp -a /opt/box/. $D/opt-box/
# box.conf: keep the variable NAMES, replace every value
sed -E 's/^([A-Za-z_][A-Za-z0-9_]*)=.*/\1=<set-on-box>/' /etc/academorix-build-box/box.conf > $D/etc-academorix-build-box/box.conf
for f in lukas-pending.md batch-hold.txt box-green-status.tsv nightly.log backup.log; do [ -f /work/state/$f ] && cp -a /work/state/$f $D/state/; done
cp -a /work/state/lukas-apps-build/known-on-main.tsv $D/state/ 2>/dev/null
cp -a /work/state/lukas-gate-scripts $D/state/ 2>/dev/null
cp -a /work/tmp/lukas/*.sh /work/tmp/*.sh /work/tmp/*.py $D/gate-scripts/ 2>/dev/null
cp -a /work/tmp/landing-gl-allow.json $D/gate-scripts/ 2>/dev/null
cat > $D/README.md <<EOF
# box-tooling snapshot ($STAMP)

Copy of the build-box tooling so GitHub holds it (CTO 2 Dec; replaces ACA-3149 cross-account images). Never merged into development.

- opt-box/: /opt/box as installed on box 1 (bootstrap, runner, train, bin).
- etc-academorix-build-box/box.conf: variable names only; every value replaced with <set-on-box>. instance.env is not copied.
- state/: Lukas's ledgers (pending, holds, known-on-main ceilings, gate-script dated copies, logs). /work/state/deploy is not copied.
- gate-scripts/: /work/tmp/lukas/*.sh, /work/tmp/*.sh and *.py (the land gate and test-box runners).
EOF
(cd /work/worktrees/gate-dev-f6672 && mise exec -- gitleaks detect --no-git --source $D --redact --no-banner -v) > /work/tmp/lukas/box-tooling-gitleaks.log 2>&1; g=$?   # repo-pinned gitleaks
echo "gitleaks rc=$g ($(grep -c 'Finding:' /work/tmp/lukas/box-tooling-gitleaks.log) findings)"
[ $g = 0 ] || { echo "STOP: gitleaks findings, nothing committed"; grep -E '^(File|RuleID):' /work/tmp/lukas/box-tooling-gitleaks.log | head -20; exit 1; }
export GIT_INDEX_FILE=/work/tmp/lukas/box-tooling-$STAMP.index
git -C $H --work-tree=$D add -A . && T=$(git -C $H write-tree) || exit 1
P=$(git -C $H rev-parse -q --verify refs/heads/box-tooling)
C=$(git -C $H -c user.name="Lukas (build box)" -c user.email="lukas@build-box.invalid" commit-tree $T ${P:+-p $P} -m "box-tooling snapshot $STAMP (box 1 tooling + Lukas ledgers; values stripped; gitleaks clean)")
git -C $H update-ref refs/heads/box-tooling $C ${P:-}
echo "box-tooling $C files=$(git -C $H ls-tree -r --name-only $C | wc -l) stripped: box.conf values ($(grep -c '=<set-on-box>' $D/etc-academorix-build-box/box.conf) vars), instance.env, state/deploy"
