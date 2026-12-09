#!/usr/bin/env bash
# Purpose: the Academorix production hot path (owner, 9 Dec 2026; ACA-4070). One git ref goes straight to
#          production on this box: checkout, light checks, image build, deploy, smoke, automatic rollback.
#          No CI, no full suite, no box gate, no review (hot-deploy-no-gates-2026-12-09).
# Usage:   /work/academorix-prod/hotdeploy.sh <ref>
#          <ref> is a branch of the box mirror (/work/git/academorix-legacy.git, e.g. production/hetzner),
#          a refs/hot/<sha> ref, or a commit sha in it. The Mac wrapper
#          (~/idris-box-scripts/academorix/hotdeploy.sh <worktree>) pushes a worktree's HEAD and calls this.
# Env:     HOTDEPLOY_SOURCE   free text logged with the deploy (the wrapper sets mac:<worktree>@<branch>)
#          HOTDEPLOY_SKIP_CHECKS=1  skip the light checks (an emergency rollback to a known-good commit)
# Steps:   1 fetch the mirror and check the ref out in /work/academorix-prod/src (fast-forward when it can);
#          2 light checks on the touched packages only: oxfmt + oxlint on the changed files, the typecheck
#            script of each touched workspace package, and the changed test files (vitest / node --test;
#            services/ tests need `encore test` with a database and are skipped here);
#          3 build.sh <sha> (both images; the sha becomes APP_SHA);
#          the install, typechecks and build run through /work/heavy.sh in its priority lane
#          (HEAVY_PRIORITY=1: one priority job at a time box-wide, never queued behind Tanel lane jobs;
#          HOTDEPLOY_HEAVY_PRIORITY=0 queues in the normal lane instead). The changed tests run directly.
#          4 APP_SHA=<sha> in .env, deploy.sh (key-only, split-secrets, minio-init, migrate, app, scheduler, smoke);
#            the app is replaced with no gap (swap-app.sh: the new image first serves as a second container
#            with the tunnel's alias "app", then app is recreated, then the bridge stops); a rollback swaps the
#            same way;
#          5 public smoke: https://api.academorix.com/identity/me answers 401;
#          on a failed check or build nothing is deployed (the checkout returns to where it was);
#          on a failed deploy or smoke: the previous APP_SHA, its out/ files and its checkout come back and
#          app + scheduler are brought up again. Database migrations are forward-only: a rollback keeps them.
#          After a good deploy only the current and the previous images are kept.
# Logs:    one line per step to /work/academorix-prod/hotdeploy.log; the full output of each run in
#          /work/academorix-prod/hotdeploy-runs/<time>-<sha>.log.
# Boundary: never prints or copies a secret value (up.sh and split-secrets.sh move them between tmpfs
#           files); never deletes a volume or data; one deploy at a time (flock).
set -Eeuo pipefail

P=/work/academorix-prod
SRC=$P/src
SELFHOST=$SRC/infra/selfhost
MIRROR=/work/git/academorix-legacy.git
LOG=$P/hotdeploy.log
RUNS=$P/hotdeploy-runs
RELEASES=$P/releases
PUBLIC_URL=https://api.academorix.com
MIN_FREE_INODES=${MIN_FREE_INODES:-800000}
MIN_FREE_GB=${MIN_FREE_GB:-12}
export PATH=$P/tools/bin:$P/encore/bin:$PATH
export HEAVY_PRIORITY="${HOTDEPLOY_HEAVY_PRIORITY:-1}"

REF="${1:-}"
[ -n "$REF" ] || { echo "usage: $0 <ref on the box mirror>" >&2; exit 2; }

# Detach from the caller: an ssh drop never stops a deploy half way. The parent streams the run log.
if [ "${HOTDEPLOY_CHILD:-0}" != 1 ]; then
  mkdir -p "$RUNS"
  RUNLOG="$RUNS/$(date -u +%Y%m%dT%H%M%SZ)-$$.log"
  STATUS="$RUNLOG.status"
  : >"$RUNLOG"
  HOTDEPLOY_CHILD=1 HOTDEPLOY_RUNLOG="$RUNLOG" setsid nohup bash -c '"$0" "$@"; echo $? >"'"$STATUS"'"' "$0" "$@" \
    >>"$RUNLOG" 2>&1 </dev/null &
  CHILD=$!
  echo "hotdeploy: run log $RUNLOG (pid $CHILD; it keeps running if this connection drops)"
  tail -n +1 -f --pid="$CHILD" "$RUNLOG" 2>/dev/null || true
  wait "$CHILD" 2>/dev/null || true
  rc=$(cat "$STATUS" 2>/dev/null || echo 1)
  exit "$rc"
fi

exec 9>"$P/.hotdeploy.lock"
flock -n 9 || { echo "hotdeploy: another deploy is running (flock $P/.hotdeploy.lock)"; exit 75; }

ts() { date -u +%Y-%m-%dT%H:%M:%SZ; }
SOURCE="${HOTDEPLOY_SOURCE:-box}"
RUN_ID="$(date -u +%Y%m%dT%H%M%SZ)"
logline() { echo "$(ts) [$RUN_ID] $*" | tee -a "$LOG"; }
step() { echo; echo "=== $(ts) $*"; }

app_sha_in_env() { sed -n 's/^APP_SHA=//p' "$SELFHOST/.env" | tail -1; }
set_app_sha() { # rewrite only the APP_SHA line of .env (a sha, not a secret); mode 600 kept
  local sha="$1" tmp
  tmp="$(mktemp "$SELFHOST/.env.XXXXXX")"
  chmod 600 "$tmp"
  awk -v s="$sha" 'BEGIN{d=0} /^APP_SHA=/{ if(!d){print "APP_SHA=" s; d=1}; next } {print} END{ if(!d) print "APP_SHA=" s }' \
    "$SELFHOST/.env" >"$tmp"
  mv -f -- "$tmp" "$SELFHOST/.env"
}
snapshot_out() { # keep the compose files the build wrote (buckets, crontab, infra config) per image sha
  local sha="$1"
  mkdir -p "$RELEASES/$sha"
  rm -rf -- "$RELEASES/$sha/out.new"
  cp -a "$SELFHOST/out" "$RELEASES/$sha/out.new"
  rm -rf -- "$RELEASES/$sha/out"
  mv -- "$RELEASES/$sha/out.new" "$RELEASES/$sha/out"
}
restore_out() {
  local sha="$1"
  [ -d "$RELEASES/$sha/out" ] || { echo "hotdeploy: no saved out/ for $sha"; return 1; }
  cp -a "$RELEASES/$sha/out/." "$SELFHOST/out/"
}
checkout_to() { # <commit> <branch or empty>; then the commit's compose override is the one compose reads
  if [ -n "$2" ]; then git -C "$SRC" checkout -q -B "$2" "$1"; else git -C "$SRC" checkout -q --detach "$1"; fi
  if [ -f "$SELFHOST/hetzner/docker-compose.override.yml" ]; then
    cp "$SELFHOST/hetzner/docker-compose.override.yml" "$SELFHOST/docker-compose.override.yml"
  fi
}
strip_appledouble() {
  find "$SRC" \( -name node_modules -o -name .git \) -prune -o -name '._*' -type f -print0 | xargs -0 -r rm -fv --
}
abort_before_deploy() { # nothing was deployed: put the checkout back
  trap - ERR
  logline "ABORT new=$NEW at $1; production untouched (still $CUR_SHA)"
  checkout_to "$OLD" "$OLD_BRANCH" || true
  exit 1
}

PHASE=pre
on_err() {
  local line="$1"
  trap - ERR
  case "$PHASE" in
    pre) logline "ABORT ref=$REF: unexpected error at line $line before any change"; exit 1 ;;
    checkout) abort_before_deploy "unexpected error at line $line" ;;
    deploy) rollback "unexpected error at line $line" ;;
    *) logline "WARN unexpected error at line $line after a good deploy; production is on ${NEW:-?}"; exit 0 ;;
  esac
}
trap 'on_err $LINENO' ERR
public_smoke() {
  local code i
  for i in $(seq 1 12); do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$PUBLIC_URL/identity/me" || true)
    echo "public $PUBLIC_URL/identity/me → $code (try $i)"
    [ "$code" = 401 ] && return 0
    sleep 5
  done
  return 1
}

# ---------------------------------------------------------------- preflight
step "preflight"
free_inodes=$(df --output=iavail / | tail -1 | tr -d ' ')
free_gb=$(df --output=avail -BG / | tail -1 | tr -dc '0-9')
echo "free inodes $free_inodes, free disk ${free_gb}G"
if [ "$free_inodes" -lt "$MIN_FREE_INODES" ] || [ "$free_gb" -lt "$MIN_FREE_GB" ]; then
  logline "ABORT ref=$REF: low disk (inodes $free_inodes < $MIN_FREE_INODES or ${free_gb}G < ${MIN_FREE_GB}G); nothing changed"
  exit 3
fi
if [ -n "$(git -C "$SRC" status --porcelain --untracked-files=no)" ]; then
  git -C "$SRC" status --short --untracked-files=no
  logline "ABORT ref=$REF: the production worktree has uncommitted tracked changes; nothing changed"
  exit 3
fi
OLD=$(git -C "$SRC" rev-parse HEAD)
OLD_BRANCH=$(git -C "$SRC" symbolic-ref -q --short HEAD || true)
CUR_SHA=$(app_sha_in_env)
[[ "$CUR_SHA" =~ ^[0-9a-f]{40}$ ]] || { logline "ABORT: no APP_SHA in .env"; exit 3; }

# ---------------------------------------------------------------- 1 checkout
step "1 fetch + checkout $REF"
git -C "$SRC" fetch -q --prune mirror '+refs/heads/*:refs/remotes/mirror/*' '+refs/hot/*:refs/hot/*'
BRANCH=""
if git -C "$SRC" show-ref -q --verify "refs/remotes/mirror/$REF"; then
  BRANCH="$REF"
  NEW=$(git -C "$SRC" rev-parse "refs/remotes/mirror/$REF^{commit}")
elif NEW=$(git -C "$SRC" rev-parse -q --verify "$REF^{commit}"); then
  :
else
  logline "ABORT ref=$REF: not found on the mirror $MIRROR; nothing changed"
  exit 2
fi
if git -C "$SRC" ls-tree -r --name-only "$NEW" | grep -qE '(^|/)\._[^/]*$'; then
  logline "ABORT ref=$REF new=$NEW: the commit tracks macOS ._* files; strip them and commit again"
  exit 2
fi
FF=no
git -C "$SRC" merge-base --is-ancestor "$OLD" "$NEW" && FF=yes
logline "START ref=$REF new=$NEW old=$OLD app_sha=$CUR_SHA ff=$FF source=$SOURCE run=${HOTDEPLOY_RUNLOG:-}"
PHASE=checkout
checkout_to "$NEW" "$BRANCH"
strip_appledouble
BASE=$(git -C "$SRC" merge-base "$OLD" "$NEW" || echo "$OLD")
mapfile -t CHANGED < <(git -C "$SRC" diff --name-only --diff-filter=ACMR "$BASE" "$NEW")
echo "changed files: ${#CHANGED[@]}"
printf '  %s\n' "${CHANGED[@]:0:50}"

# Lockfile changed (or never installed): frozen install of the production worktree first (hard links to
# /work/pnpm-store: few inodes). The checks run in it; build.sh installs again in its own run folder.
if [ ! -f "$SRC/node_modules/.modules.yaml" ] || ! git -C "$SRC" diff --quiet "$OLD" "$NEW" -- pnpm-lock.yaml; then
  step "pnpm install --frozen-lockfile"
  (cd "$SRC" && HEAVY_TIMEOUT=1500 /work/heavy.sh pnpm install --frozen-lockfile --store-dir /work/pnpm-store) ||
    abort_before_deploy "pnpm install"
fi

# ---------------------------------------------------------------- 2 light checks
if [ "${HOTDEPLOY_SKIP_CHECKS:-0}" = 1 ]; then
  logline "CHECKS skipped (HOTDEPLOY_SKIP_CHECKS=1)"
elif [ "${#CHANGED[@]}" -eq 0 ]; then
  logline "CHECKS none (no changed files)"
else
  step "2 light checks"
  cd "$SRC"
  checks_ok=1
  mapfile -t FMT < <(printf '%s\n' "${CHANGED[@]}" | grep -E '\.(ts|tsx|js|mjs|cjs|json|jsonc|md|mdx|yaml|yml|css)$' || true)
  mapfile -t LINT < <(printf '%s\n' "${CHANGED[@]}" | grep -E '\.(ts|tsx|js|mjs|cjs)$' || true)
  if [ "${#FMT[@]}" -gt 0 ]; then
    echo "--- oxfmt --check (${#FMT[@]} files)"
    node_modules/.bin/oxfmt --check --no-error-on-unmatched-pattern "${FMT[@]}" || checks_ok=0
  fi
  if [ "${#LINT[@]}" -gt 0 ]; then
    echo "--- oxlint (${#LINT[@]} files)"
    node_modules/.bin/oxlint -c .oxlintrc.jsonc --no-error-on-unmatched-pattern "${LINT[@]}" || checks_ok=0
  fi
  # The touched workspace packages: the nearest package.json above each changed file (never the root).
  # Only what this script ships (services, packages, infra): the frontend apps and workers deploy to
  # Cloudflare on their own path, and this box cannot build them (no HeroUI Pro packages here).
  declare -A PKG=()
  for f in "${CHANGED[@]}"; do
    d=$(dirname "$f")
    while [ "$d" != "." ] && [ ! -f "$d/package.json" ]; do d=$(dirname "$d"); done
    case "$d" in
      .) ;;
      apps/* | workers/*) echo "--- $d not checked here (a frontend; not in the backend image)" ;;
      *) PKG["$d"]=1 ;;
    esac
  done
  for d in "${!PKG[@]}"; do
    if node -e 'process.exit(require("./"+process.argv[1]+"/package.json").scripts?.typecheck ? 0 : 1)' "$d"; then
      echo "--- typecheck $d"
      (cd "$d" && NODE_OPTIONS=--max-old-space-size=8192 HEAVY_TIMEOUT=1800 /work/heavy.sh pnpm run typecheck) || checks_ok=0
    fi
  done
  # The changed test files, run in their own package.
  mapfile -t TESTS < <(printf '%s\n' "${CHANGED[@]}" | grep -E '(__tests__/.*|\.(test|spec))\.(ts|tsx|mts|js|mjs)$' | grep -E '\.(test|spec)\.|__tests__/' || true)
  declare -A TBYPKG=()
  for f in "${TESTS[@]}"; do
    case "$f" in */fixtures/* | */__fixtures__/*) continue ;; esac
    d=$(dirname "$f")
    while [ "$d" != "." ] && [ ! -f "$d/package.json" ]; do d=$(dirname "$d"); done
    case "$d" in . | apps/* | workers/*) continue ;; esac
    TBYPKG["$d"]+="${f#"$d"/} "
  done
  for d in "${!TBYPKG[@]}"; do
    read -r -a files <<<"${TBYPKG[$d]}"
    case "$d" in
      services | services/*)
        echo "--- tests in $d skipped (encore test needs a database): ${files[*]}"
        continue
        ;;
    esac
    runner=$(node -e 'const s=require("./"+process.argv[1]+"/package.json").scripts?.test||""; console.log(/vitest/.test(s)?"vitest":/node --test/.test(s)?"node":"")' "$d")
    case "$runner" in
      vitest) echo "--- vitest $d: ${files[*]}"
        (cd "$d" && timeout 900 pnpm exec vitest run "${files[@]}") || checks_ok=0 ;;
      node) echo "--- node --test $d: ${files[*]}"
        (cd "$d" && timeout 900 node --test "${files[@]}") || checks_ok=0 ;;
      *) echo "--- tests in $d skipped (no vitest / node --test script): ${files[*]}" ;;
    esac
  done
  cd "$P"
  [ "$checks_ok" = 1 ] || abort_before_deploy "light checks"
  logline "CHECKS ok (${#CHANGED[@]} files, packages: ${!PKG[*]})"
fi

# ---------------------------------------------------------------- 3 build
step "3 build $NEW"
mkdir -p "$SELFHOST/out"
[ -d "$RELEASES/$CUR_SHA/out" ] || snapshot_out "$CUR_SHA"
T0=$(date +%s)
if docker image inspect "academorix-backend:$NEW" >/dev/null 2>&1 && docker image inspect "academorix-migrate:$NEW" >/dev/null 2>&1 &&
  [ -d "$RELEASES/$NEW/out" ]; then
  echo "images for $NEW already built: reused"
  restore_out "$NEW"
else
  HEAVY_TIMEOUT=3600 /work/heavy.sh bash "$P/build.sh" "$NEW" || {
    rm -rf -- "$P"/run/selfhost-build.* # this build's own throwaway run folder (build-image.sh keeps it on failure)
    restore_out "$CUR_SHA" || true
    abort_before_deploy "build"
  }
  snapshot_out "$NEW"
fi
logline "BUILD ok new=$NEW in $(($(date +%s) - T0))s"

# ---------------------------------------------------------------- 4 deploy, 5 smoke, rollback
rollback() {
  local why="$1"
  trap - ERR
  logline "ROLLBACK from $NEW to $CUR_SHA ($why)"
  step "ROLLBACK to $CUR_SHA"
  set +e
  checkout_to "$OLD" "$OLD_BRANCH"
  restore_out "$CUR_SHA"
  set_app_sha "$CUR_SHA"
  (
    set -e
    cd "$SELFHOST"
    ./up.sh --key-only
    bash "$P/split-secrets.sh"
    bash "$P/swap-app.sh"
    if [ -f hetzner/full-crontab.mjs ] && grep -q scheduler.full.crontab docker-compose.override.yml; then
      node hetzner/full-crontab.mjs out/crons.json /work/academorix-prod/scheduler.full.crontab
    fi
    ./up.sh --build --force-recreate scheduler
    ./smoke.sh
  )
  local rc=$?
  public_smoke || rc=1
  set -e
  if [ "$rc" = 0 ]; then
    logline "RESULT rolled-back new=$NEW app_sha=$CUR_SHA (production is on the previous image; migrations of $NEW stay applied)"
  else
    logline "RESULT ROLLBACK-FAILED new=$NEW app_sha=$CUR_SHA: production needs a person NOW (see ${HOTDEPLOY_RUNLOG:-the run log})"
  fi
  exit 1
}

step "4 deploy $NEW"
PHASE=deploy
set_app_sha "$NEW"
bash "$P/deploy.sh" || rollback "deploy.sh or local smoke failed"
step "5 public smoke"
public_smoke || rollback "public smoke failed"
logline "SMOKE ok (local + $PUBLIC_URL/identity/me 401)"
PHASE=finished

# ---------------------------------------------------------------- record, prune
echo "$NEW" >"$P/SHA"
echo "$CUR_SHA" >"$P/PREV_SHA"
step "prune images (keep $NEW and $CUR_SHA)"
for repo in academorix-backend academorix-migrate; do
  docker image ls --format '{{.Repository}}:{{.Tag}}' "$repo" | while read -r img; do
    tag=${img#*:}
    if [ "$tag" != "$NEW" ] && [ "$tag" != "$CUR_SHA" ]; then
      if docker image rm "$img" >/dev/null 2>&1; then echo "removed $img"; else echo "kept $img (in use)"; fi
    fi
  done
done
ls -1t "$RELEASES" | tail -n +6 | while read -r old; do
  [ "$old" = "$NEW" ] || [ "$old" = "$CUR_SHA" ] || rm -rf -- "${RELEASES:?}/$old"
done
logline "RESULT deployed new=$NEW prev=$CUR_SHA branch=${BRANCH:-detached} source=$SOURCE"
