#!/usr/bin/env bash
# File contract:
# Purpose: run one week-plan brief end to end with opencode + GLM-5 (docs/plans/glm-week.md):
#          fresh worktree from academorix/main -> install -> brief -> delegate.mjs -> verify -> scope check.
#          It never commits; `glm-ship.sh <slug>` does that after a human/Claude look.
# Usage:   tools/scripts/glm-run.sh <slug>          (brief: docs/briefs/week/<slug>.md)
# Secrets: none. GitHub auth comes from the gh keyring account academorix-user.
set -euo pipefail

slug="${1:?usage: glm-run.sh <slug>}"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
brief_src="$repo/docs/briefs/week/$slug.md"
wt="$repo/.claude/worktrees/glm-$slug"
[ -f "$brief_src" ] || { echo "no brief: $brief_src" >&2; exit 2; }

export GH_TOKEN="$(gh auth token -u academorix-user)"
git_auth=(-c credential.helper= -c 'credential.helper=!gh auth git-credential')

echo "== fetch main"
git -C "$repo" "${git_auth[@]}" fetch -q academorix
if [ ! -d "$wt" ]; then
  git -C "$repo" worktree add -q -B "glm/$slug" "$wt" academorix/main
fi
git -C "$wt" merge-base --is-ancestor academorix/main HEAD || { echo "worktree not based on main" >&2; exit 3; }

echo "== install"
(cd "$wt" && pnpm install --frozen-lockfile >/dev/null)

echo "== brief"
mkdir -p "$wt/.agents/briefs"
sed "s#{{WT}}#$wt#g" "$brief_src" > "$wt/.agents/briefs/$slug.md"

echo "== wait for load < 9"
until [ "$(sysctl -n vm.loadavg | awk '{print int($2)}')" -lt 9 ]; do sleep 30; done

echo "== delegate (GLM-5)"
(cd "$wt" && node tools/scripts/delegate.mjs --agent build --brief ".agents/briefs/$slug.md")

echo "== verify (commands from the brief's Verify section)"
awk '/^## Verify/{f=1;next} /^## /{f=0} f && NF && $0 !~ /^\(/' "$wt/.agents/briefs/$slug.md" |
while IFS= read -r cmd; do
  echo "\$ $cmd"
  (cd "$wt" && bash -c "$cmd") || { echo "VERIFY FAILED: $cmd" >&2; exit 4; }
done

echo "== changed files (compare with the brief's 'Files you may touch')"
git -C "$wt" status --porcelain | grep -v -E ' (\.agents/|apps/web/next-env\.d\.ts|apps/mobile/uniwind-types\.d\.ts)' || true
echo "Next: review the diff (git -C $wt diff), then tools/scripts/glm-ship.sh $slug"
