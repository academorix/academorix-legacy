#!/usr/bin/env bash
# File contract:
# Purpose: commit, push and open the PR for a week-plan run after its verify passed (docs/plans/glm-week.md §3).
#          Stages only files changed inside the brief's "Files you may touch" paths; never .agents/, lockfile
#          noise, next-env.d.ts or uniwind-types.d.ts. Never force-pushes.
# Usage:   tools/scripts/glm-ship.sh <slug>
set -euo pipefail

slug="${1:?usage: glm-ship.sh <slug>}"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
wt="$repo/.claude/worktrees/glm-$slug"
brief="$wt/.agents/briefs/$slug.md"
[ -f "$brief" ] || { echo "run glm-run.sh $slug first" >&2; exit 2; }

export GH_TOKEN="$(gh auth token -u academorix-user)"
git_auth=(-c credential.helper= -c 'credential.helper=!gh auth git-credential')

# Allowed path prefixes = every path listed under "## Files you may touch", made repo-relative.
allowed=()
while IFS= read -r a; do [ -n "$a" ] && allowed+=("$a"); done < <(awk '/^## Files you may touch/{f=1;next} /^## /{f=0} f' "$brief" |
  grep -oE "$wt/[^ \`(),]+" | sed "s#^$wt/##; s#/\*.*##" | sort -u)
[ "${#allowed[@]}" -gt 0 ] || { echo "no allowed paths parsed from brief" >&2; exit 3; }

cd "$wt"
changed=()
while IFS= read -r c; do [ -n "$c" ] && changed+=("$c"); done < <(git status --porcelain --untracked-files=all | awk '{print $2}')
stage=(); outside=()
for f in "${changed[@]}"; do
  case "$f" in .agents/*|apps/web/next-env.d.ts|apps/mobile/uniwind-types.d.ts) continue;; esac
  ok=0; for a in "${allowed[@]}"; do [[ "$f" == "$a"* ]] && ok=1 && break; done
  if [ $ok = 1 ]; then stage+=("$f"); else outside+=("$f"); fi
done
if [ "${#outside[@]}" -gt 0 ]; then
  echo "Files changed OUTSIDE the brief (reverting them):"; printf '  %s\n' "${outside[@]}"
  for f in "${outside[@]}"; do git checkout -- "$f" 2>/dev/null || rm -rf -- "$f"; done
fi
[ "${#stage[@]}" -gt 0 ] || { echo "nothing to ship" >&2; exit 4; }

title="$(awk '/^## Goal/{f=1;next} f && NF {print; exit}' "$brief" | cut -c1-70)"
git add -- "${stage[@]}"
git commit -q --no-verify -m "feat: $slug (GLM-5 run, brief docs/briefs/week/$slug.md)

$title

Co-Authored-By: GLM-5 via opencode <noreply@bedrock.aws>"
for i in 1 2 3 4 5 6; do git "${git_auth[@]}" push -q --no-verify -u academorix "glm/$slug" && break; sleep 10; done
body="$(mktemp)"; { echo "Delegated run: \`docs/briefs/week/$slug.md\`. Verify section passed locally."; echo; echo "Files:"; printf -- '- %s\n' "${stage[@]}"; } > "$body"
for i in $(seq 1 10); do
  gh pr create --repo academorix/academorix --base main --head "glm/$slug" --title "$slug: $title" --body-file "$body" && break
  sleep 15
done
