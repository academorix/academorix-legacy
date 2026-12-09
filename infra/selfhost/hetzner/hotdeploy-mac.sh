#!/usr/bin/env bash
# Purpose: hot-deploy one Academorix worktree on this Mac straight to production (owner, 9 Dec 2026; ACA-4070).
# Usage:   ~/idris-box-scripts/academorix/hotdeploy.sh <mac worktree>
# How:     1. refuses uncommitted changes (tracked or untracked; macOS ._* AppleDouble files are ignored here
#             and never travel: this pushes git objects, not a tar of the folder) and a HEAD that tracks a ._* file;
#          2. pushes the worktree's committed HEAD to the box mirror over ssh (the box has no GitHub
#             credentials): refs/hot/<sha> always, and refs/heads/<branch> when it fast-forwards;
#          3. runs /work/academorix-prod/hotdeploy.sh on the box (checkout, light checks, build, deploy, smoke,
#             automatic rollback) with the branch, or the sha when the branch push was refused, and streams it.
# Env:     BOX_HOST (default ssh-tanel-build.figentra.com), BOX_USER (default build)
# Exit:    the box script's code: 0 deployed; 1 aborted before deploy or rolled back; 2/3 refused; 75 busy.
set -euo pipefail
WT="${1:-}"
[ -n "$WT" ] && [ -d "$WT" ] || { echo "usage: $0 <mac worktree>" >&2; exit 2; }
HOST="${BOX_HOST:-ssh-tanel-build.figentra.com}"
BUSER="${BOX_USER:-build}"
MIRROR=/work/git/academorix-legacy.git
TOP="$(git -C "$WT" rev-parse --show-toplevel)"

dirty="$(git -C "$TOP" status --porcelain=v1 --untracked-files=all | grep -vE '(^|/)\._[^/]*"?$' || true)"
if [ -n "$dirty" ]; then
  echo "hotdeploy: REFUSED: $TOP has uncommitted changes; commit them first:" >&2
  printf '%s\n' "$dirty" | head -30 >&2
  exit 2
fi
if git -C "$TOP" ls-tree -r --name-only HEAD | grep -qE '(^|/)\._[^/]*$'; then
  echo "hotdeploy: REFUSED: HEAD tracks macOS ._* files; git rm them and commit again" >&2
  exit 2
fi
SHA="$(git -C "$TOP" rev-parse HEAD)"
BR="$(git -C "$TOP" symbolic-ref -q --short HEAD || true)"
echo "hotdeploy: $TOP ${BR:-(detached)} @ $SHA"
git -C "$TOP" log -1 --format='  %s' "$SHA"

URL="ssh://$BUSER@$HOST$MIRROR"
git -C "$TOP" push -q "$URL" "$SHA:refs/hot/$SHA" || { echo "hotdeploy: push to the box mirror failed" >&2; exit 3; }
REF="$SHA"
if [ -n "$BR" ]; then
  if git -C "$TOP" push -q "$URL" "$SHA:refs/heads/$BR"; then
    REF="$BR"
  else
    echo "hotdeploy: the mirror refused $BR (not a fast-forward): deploying the sha $SHA instead" >&2
  fi
fi

SOURCE="mac:$TOP@${BR:-detached}"
exec ssh -o BatchMode=yes -o ServerAliveInterval=30 "$BUSER@$HOST" \
  "HOTDEPLOY_SOURCE=$(printf %q "$SOURCE") /work/academorix-prod/hotdeploy.sh $(printf %q "$REF")"
