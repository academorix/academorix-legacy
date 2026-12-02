#!/usr/bin/env bash
# new-secrets.sh <base> <tip>: the Encore secret() names declared at <tip> under services/ that <base> does not declare.
# Names only; never a value. Prints "new_secrets: <names>" or "new_secrets: none". (CTO 1 Dec, after ACA-8.)
# ACA-3121 (2 Dec): refs are resolved to commit shas in the CALLER's repository first (a lane or train worktree), then
# in the hub, so "HEAD" means the caller's tip, never the hub's HEAD. Prints the shas it compared; exits 2 if a ref
# cannot be resolved (no silent fallback).
set -u
H=/work/git/academorix.git
res() { git rev-parse -q --verify "$1^{commit}" 2>/dev/null || git -C "$H" rev-parse -q --verify "$1^{commit}" 2>/dev/null; }
b=$(res "${1:?base}") || { echo "new_secrets: cannot resolve base '$1'"; exit 2; }
t=$(res "${2:?tip}") || { echo "new_secrets: cannot resolve tip '$2'"; exit 2; }
git -C "$H" cat-file -e "$t^{commit}" 2>/dev/null || { echo "new_secrets: tip ${t:0:10} is not in the hub (push it first)"; exit 2; }
names() { git -C "$H" grep -hoE 'secret\("[A-Za-z0-9_]+"\)' "$1" -- 'services/**/*.ts' 2>/dev/null | sed -E 's/secret\("([^"]+)"\)/\1/' | sort -u; }
new=$(comm -13 <(names "$b") <(names "$t") | tr '\n' ' ')
echo "new_secrets: ${new:-none} (base ${b:0:10}, tip ${t:0:10})"
