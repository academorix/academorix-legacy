#!/usr/bin/env bash
# mirror-scan.sh <branch>: gitleaks over every commit of hub branch <branch> not on development, with
# development's rules (.gitleaks.toml) and fingerprints (.gitleaksignore) and the mise-pinned gitleaks
# outside any checkout. Prints "CLEAN <sha40> <n commits>" or "LEAKS <count> <sha40>" (redacted; no secret
# text is ever printed). Used before a review branch is mirrored to GitHub (owner 1 Dec, via the CTO).
set -uo pipefail
B=${1:?branch}; case "$B" in window-c/review-*|window-b/*|wb/*) ;; *) echo "refused: not a review branch"; exit 2;; esac
HUB=/work/git/academorix.git; GL=/home/build/.local/share/mise/installs/gitleaks/8.30.1/gitleaks
[ -x "$GL" ] || { echo "no gitleaks"; exit 3; }
SHA=$(git -C "$HUB" rev-parse -q --verify "refs/heads/$B^{commit}") || { echo "no such branch"; exit 2; }
DEV=$(git -C "$HUB" rev-parse refs/heads/development)
T=$(mktemp -d /work/tmp/lukas/mirror-scan.XXXXXX) || exit 3
git -C "$HUB" show "$DEV:.gitleaks.toml" > "$T/rules.toml" 2>/dev/null || : > "$T/rules.toml"
git -C "$HUB" show "$DEV:.gitleaksignore" > "$T/ignore" 2>/dev/null || : > "$T/ignore"
N=$(git -C "$HUB" rev-list --count "$DEV..$SHA")
CFG=(); [ -s "$T/rules.toml" ] && CFG=(--config "$T/rules.toml")
"$GL" git "$HUB" --log-opts="$DEV..$SHA" "${CFG[@]}" --gitleaks-ignore-path "$T/ignore" --redact --no-banner \
  --report-format json --report-path "$T/report.json" > "$T/out.txt" 2>&1; rc=$?
C=$(python3 -c "import json,sys;print(len(json.load(open(sys.argv[1]))))" "$T/report.json" 2>/dev/null || echo "?")
if [ $rc -eq 0 ] && [ "$C" = "0" ]; then echo "CLEAN $SHA $N"; else
  echo "LEAKS $C $SHA"; python3 -c "import json,sys;[print(' ',f['RuleID'],f['File'],f['StartLine'],f['Commit'][:10]) for f in json.load(open(sys.argv[1]))]" "$T/report.json" 2>/dev/null | head -20; fi
case "$T" in /work/tmp/lukas/mirror-scan.*) rm -rf -- "$T";; esac
