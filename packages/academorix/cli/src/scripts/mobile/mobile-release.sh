#!/usr/bin/env bash
# Build and/or submit the mobile app with EAS, safely. A HUMAN runs this (EAS builds cost money and
# store submits are outward-facing). It always works from a clean checkout of the commit you ship,
# never from a working copy with local edits or an old branch (2026-10-18: a build from a stale
# checkout shipped code ~970 commits behind main).
#
#   pnpm academorix mobile build   [ios|android|all] [profile]   build only            (default: all production)
#   pnpm academorix mobile submit  [ios|android|all]             submit latest builds  (default: all)
#   pnpm academorix mobile release [ios|android|all]             build + auto-submit   (default: all)
#
# What it guarantees:
#   - runs from a fresh worktree of origin/main at .claude/worktrees/mobile-release (created/updated
#     here), so EAS reads apps/academorix/mobile — never the repo root (a stray root app.json/eas.json means EAS
#     ran from the wrong folder);
#   - shows the commit and asks you to confirm before any paid build or store submit;
#   - android submit goes to the internal track as a draft (eas.json submit.production).
# iOS submit needs an Apple ID with App Manager/Admin on team X9L33G82W3 (or an ASC API key);
# Android submit needs the Google Play service account in EAS credentials. The FIRST Android upload
# must be done by hand in Play Console.
set -euo pipefail

cmd=${1:?usage: mobile-release.sh build|submit|release [ios|android|all] [profile]}
platform=${2:-all}
profile=${3:-production}
case "$platform" in ios|android|all) ;; *) echo "platform must be ios, android or all" >&2; exit 1 ;; esac

repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
# Worktrees share one .git; resolve the main repository so the release worktree path is stable.
main_repo=$(cd "$(git -C "$repo" rev-parse --git-common-dir)/.." && pwd)
wt="$main_repo/.claude/worktrees/mobile-release"

git -C "$main_repo" fetch -q origin main
if [ -d "$wt" ]; then
  if [ -n "$(git -C "$wt" status --porcelain --untracked-files=no)" ]; then
    echo "$wt has local edits; refusing to build. Commit or discard them first." >&2; exit 1
  fi
  git -C "$wt" checkout -q --detach origin/main
else
  git -C "$main_repo" worktree add -q --detach "$wt" origin/main
fi
sha=$(git -C "$wt" rev-parse --short HEAD)
msg=$(git -C "$wt" log -1 --format=%s)
rm -f "$wt/app.json" "$wt/eas.json" # stray root configs from wrong-folder runs

# EAS evaluates apps/academorix/mobile/src/app.config.ts locally, which needs the workspace deps. Install them
# once, scripts off (the licensed postinstalls are not needed to read config; EAS builds remotely).
if [ ! -d "$wt/node_modules" ]; then
  echo "Installing workspace dependencies in the release worktree (first run only)..."
  (cd "$wt" && pnpm install --frozen-lockfile --ignore-scripts --filter "@academorix/mobile..." >/dev/null)
fi

echo "Mobile $cmd · platform=$platform · profile=$profile"
echo "Commit: $sha  $msg  (origin/main)"
case "$cmd" in
  build|release) echo "Cost: each EAS build is billed (~\$2 iOS, ~\$1 Android) on the pay-as-you-go plan." ;;
  submit)
    echo "Submits the NEWEST finished $profile build per platform (not this checkout):"
    for p in $([ "$platform" = all ] && echo "ios android" || echo "$platform"); do
      (cd "$wt/apps/academorix/mobile" && npx -y eas-cli build:list --platform "$p" --status finished --buildProfile "$profile" --limit 1 --json --non-interactive 2>/dev/null) \
        | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const b=JSON.parse(s)[0];console.log(`  ${b.platform}: build ${b.appBuildVersion}, commit ${String(b.gitCommitHash).slice(0,8)}, finished ${b.completedAt}`)}catch{console.log("  (could not read the latest build)")}})'
    done
    echo "If that commit is old, cancel and run: pnpm academorix mobile build $platform" ;;
  *) echo "unknown command: $cmd" >&2; exit 1 ;;
esac
read -r -p "Type yes to continue: " ok
[ "$ok" = yes ] || { echo "Cancelled."; exit 0; }

cd "$wt/apps/academorix/mobile"
case "$cmd" in
  build)   npx -y eas-cli build --platform "$platform" --profile "$profile" ;;
  release) npx -y eas-cli build --platform "$platform" --profile "$profile" --auto-submit ;;
  submit)  npx -y eas-cli submit --platform "$platform" --profile "$profile" --latest ;;
esac
