#!/usr/bin/env bash
# Builds the self-hosted backend image and its migration image for one commit (ACA-3137, Plan B).
#
#   infra/selfhost/build-image.sh <40-char sha> --stack staging [gen-infra-config.mjs options …]
#   infra/selfhost/build-image.sh <40-char sha> --stack production --env-name production-selfhost [options …]
#   infra/selfhost/build-image.sh --ecr-tags <40-char sha>   # only print the release's three ECR tags
#
# Produces two local images:
#   academorix-backend:<sha>   `encore build docker --config <generated infra-config.json>`, base node:22-slim
#                              (what Encore Cloud runs). The config names env vars only, so the image holds
#                              no secret.
#   academorix-migrate:<sha>   postgres client + that commit's migration files + migrate.sh (runs first).
# Both carry ONE exact environment name (ACA-3982 wave r4): gen-infra-config.mjs `--env-name`, which is
# `staging-selfhost` by default and must be `--env-name production-selfhost` for production; any other name
# is refused. The backend image bakes it as its infra config's env_name (the name the boot check reads, no
# environment variable sets it); the migration image as /migrations/env-name (migrate.sh sets
# ACADEMORIX_SELFHOST=1 with it).
# The stack is REQUIRED and has no default (ACA-3982 wave r5, CTO 3 Dec): `--stack production` is refused
# unless gen-infra-config.mjs targets exactly production-selfhost, `--stack staging` unless exactly
# staging-selfhost, so an image for the wrong stack is never built. Checked before anything runs (from the
# options given, the generator's default staging-selfhost when none names it) and again on the name the
# generator wrote.
# and prints `IMAGE academorix-backend:<sha> <bytes> <human size>`, then the three tags production-selfhost
# pushes to its ONE ECR repository academorix/backend-selfhost (RUNBOOK-PROD.md §4 step 2): `<sha>` (this
# backend image), `scheduler-<sha>` (built from scheduler/) and `migrate-<sha>` (this migration image),
# one `ECR-TAG <local image or build dir> <repo>:<tag>` line each.
#
# Steps: `git archive <sha>` into a fresh run folder (never a git worktree: Encore 1.58.8 spins forever on a
# worktree's .git file), a frozen pnpm install, gen-infra-config.mjs over that tree's metadata,
# scripts/prod-node-modules.mjs (makes services/node_modules self-contained: the production closure of the
# backend's registry dependencies copied under services/, so `encore build docker`, which drops every link
# leaving the app root, ships them; without it the app crash-loops on "Cannot find package 'zod'"),
# scripts/strip-tests.mjs (no __tests__, *.test.* / *.spec.* or test fixture in the image), the two builds,
# then the image's own file list (out/image-files.txt) checked again for test paths. The run folder is
# removed on success unless KEEP_RUN=1.
#
# Environment (optional unless marked REQUIRED):
#   GIT_DIR_HUB        the repository to archive from (default: this checkout's common git dir)
#   SELFHOST_WORK      where run folders go (default: $TMPDIR, else /var/tmp)
#   PNPM_INSTALL_FLAGS default "--frozen-lockfile" (lifecycle scripts on, as Encore Cloud and the startup
#                      smoke install). A build box without registry access adds --offline.
#   INSTALLED_TREE     an installed checkout whose pnpm-lock.yaml equals the sha's: its node_modules folders are
#                      hard-linked into the run folder instead of running pnpm install (a build box that cannot
#                      reach the registry; nothing in that checkout is changed)
#   BASE_IMAGE         default node:22-slim
#   ECR_REPO           the repository URI the ECR-TAG lines name (default
#                      <account>.dkr.ecr.<SELFHOST_REGION>.amazonaws.com/academorix/backend-selfhost, a placeholder);
#                      when set, its `.dkr.ecr.<region>.` must be SELFHOST_REGION's (ACA-3982 wave r6)
#   SELFHOST_REGION    REQUIRED for `--ecr-tags` and `--stack production` (ACA-3982 wave r6: no default region;
#                      unset or empty is refused before anything runs). A `--stack staging` build may leave it
#                      unset: its ECR-TAG lines then name `<region>` (staging pushes nothing). GCC only
#                      (me-central-1): anything else is refused, except the owner's interim EU region
#                      (FIG-88, 3 Dec) eu-south-1 together with INTERIM_EU=1. Every region in the
#                      unsigned-region gate infra/selfhost/unsigned-regions.txt (eu-west-3, me-south-1;
#                      ACA-3982 waves r6, r7) is refused first, with or without INTERIM_EU (runway.yaml
#                      regions.data does not list it; it needs the owner's signature); an unreadable gate
#                      refuses every set region.
#   INTERIM_EU=1       admits SELFHOST_REGION=eu-south-1 (outside the GCC; RUNBOOK-PROD.md §1a); refused with
#                      any other region
#   KEEP_RUN=1         keep the run folder (to inspect the bundle or re-run a step)
set -euo pipefail

# No default region (ACA-3982 wave r6): unset stays empty. Which modes need it is decided below
# (--ecr-tags and --stack production refuse without it); a value that is set is always checked here.
SELFHOST_REGION="${SELFHOST_REGION:-}"
INTERIM_EU="${INTERIM_EU:-}"
[ "$INTERIM_EU" != 0 ] || INTERIM_EU=""
# ACA-3982 waves r6, r7: a set region in the ONE unsigned-region gate (infra/selfhost/unsigned-regions.txt,
# src/config.ts UNSIGNED_REGIONS reads the same file) is refused first, with or without INTERIM_EU. An
# unreadable gate refuses (fail closed).
if [ -n "$SELFHOST_REGION" ]; then
  gate_rc=0
  grep -qxF -- "$SELFHOST_REGION" "$(dirname "$0")/unsigned-regions.txt" || gate_rc=$?
  case "$gate_rc" in
    0) echo "build-image: REFUSED: SELFHOST_REGION '$SELFHOST_REGION' needs a new owner signature before any use (runway.yaml regions.data does not list it; ACA-3982), with or without INTERIM_EU" >&2; exit 2 ;;
    1) ;;
    *) echo "build-image: REFUSED: the unsigned-region gate infra/selfhost/unsigned-regions.txt could not be read; it fails closed (ACA-3982)" >&2; exit 2 ;;
  esac
fi
case "$SELFHOST_REGION:$INTERIM_EU" in
  : | me-central-1: | eu-south-1:1 | eu-hel-1:1) ;;
  :*) echo "build-image: INTERIM_EU is only for the interim EU region (eu-south-1); SELFHOST_REGION is unset" >&2; exit 2 ;;
  me-central-1:*) echo "build-image: INTERIM_EU is only for the interim EU region (eu-south-1); $SELFHOST_REGION is a GCC region (unset INTERIM_EU)" >&2; exit 2 ;;
  eu-south-1:* | eu-hel-1:*) echo "build-image: SELFHOST_REGION '$SELFHOST_REGION' is not a GCC region (me-central-1); it is an interim EU region and needs INTERIM_EU=1" >&2; exit 2 ;;
  *) echo "build-image: SELFHOST_REGION '$SELFHOST_REGION' is not a GCC region (me-central-1)" >&2; exit 2 ;;
esac
# A given ECR_REPO names its own region: it must be SELFHOST_REGION's, never another one.
if [ -n "${ECR_REPO:-}" ] && [[ "$ECR_REPO" == *.dkr.ecr.*.amazonaws.com/* ]]; then
  [ -n "$SELFHOST_REGION" ] || {
    echo "build-image: REFUSED: ECR_REPO names a region, so SELFHOST_REGION is required with it (no default region)" >&2
    exit 2
  }
  [[ "$ECR_REPO" == *".dkr.ecr.$SELFHOST_REGION.amazonaws.com/"* ]] || {
    echo "build-image: REFUSED: ECR_REPO names another region than SELFHOST_REGION '$SELFHOST_REGION'" >&2
    exit 2
  }
fi
# The region is required wherever an ECR tag names it (ACA-3982 wave r6): never a default region.
require_region() {
  [ -n "$SELFHOST_REGION" ] || {
    echo "build-image: REFUSED: SELFHOST_REGION is required for $1, there is no default region (me-central-1, or eu-south-1 with INTERIM_EU=1)" >&2
    exit 2
  }
}

# The release's three tags in the one ECR repository (src/app-stack.ts schedulerTag / migrateTag).
ecr_tags() {
  local sha="$1" repo="${ECR_REPO:-<account>.dkr.ecr.${SELFHOST_REGION:-<region>}.amazonaws.com/academorix/backend-selfhost}"
  echo "ECR-TAG academorix-backend:$sha $repo:$sha"
  echo "ECR-TAG infra/selfhost/scheduler $repo:scheduler-$sha"
  echo "ECR-TAG academorix-migrate:$sha $repo:migrate-$sha"
}
if [ "${1:-}" = "--ecr-tags" ]; then
  [[ "${2:-}" =~ ^[0-9a-f]{40}$ ]] || { echo "usage: $0 --ecr-tags <full 40-char sha>" >&2; exit 2; }
  require_region "--ecr-tags"
  ecr_tags "$2"
  exit 0
fi

SHA="${1:-}"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "usage: $0 <full 40-char sha> --stack production|staging [gen-infra-config options]" >&2; exit 2; }
shift

# The stack this build is for, and the one environment name its images must carry (ACA-3982 r5).
stack_env_name() {
  case "$1" in
    production) echo production-selfhost ;;
    staging) echo staging-selfhost ;;
    *) return 1 ;;
  esac
}
[ "${1:-}" = "--stack" ] ||
  { echo "build-image: REFUSED: name the stack: $0 <sha> --stack production|staging [gen-infra-config options] (no default)" >&2; exit 2; }
STACK="${2:-}"
WANT_ENV_NAME="$(stack_env_name "$STACK")" ||
  { echo "build-image: REFUSED: --stack is exactly production or staging, not '$STACK'" >&2; exit 2; }
shift 2
[ "$STACK" != production ] || require_region "--stack production"
# The name gen-infra-config.mjs will write, read from its options the way it reads them (flag-value pairs,
# --write-docs alone, the last --env-name wins; its default staging-selfhost). It writes out/env-name, which
# is checked again below; this check only refuses before the archive and the install.
GEN_ENV_NAME="staging-selfhost"
GEN_ARGS=("$@")
for ((i = 0; i < ${#GEN_ARGS[@]}; i++)); do
  [ "${GEN_ARGS[i]}" = "--write-docs" ] && continue
  [ "${GEN_ARGS[i]}" = "--env-name" ] && GEN_ENV_NAME="${GEN_ARGS[i + 1]-}"
  i=$((i + 1))
done
[ "$GEN_ENV_NAME" = "$WANT_ENV_NAME" ] || {
  echo "build-image: REFUSED: a $STACK build targets exactly $WANT_ENV_NAME, but gen-infra-config.mjs would target '$GEN_ENV_NAME' (pass --env-name $WANT_ENV_NAME); an image for the wrong stack is never built" >&2
  exit 2
}
echo "build-image: $STACK build, environment name $WANT_ENV_NAME"

HERE="$(cd "$(dirname "$0")" && pwd)"
HUB="${GIT_DIR_HUB:-$(git -C "$HERE" rev-parse --path-format=absolute --git-common-dir)}"
WORK="${SELFHOST_WORK:-${TMPDIR:-/var/tmp}}"
BASE_IMAGE="${BASE_IMAGE:-node:22-slim}"
read -r -a INSTALL_FLAGS <<<"${PNPM_INSTALL_FLAGS:---frozen-lockfile}"
APP_IMG="academorix-backend:$SHA"
MIG_IMG="academorix-migrate:$SHA"

git --git-dir="$HUB" cat-file -e "${SHA}^{commit}" || { echo "build-image: $SHA is not in $HUB" >&2; exit 2; }
mkdir -p "$WORK"
RUN="$(mktemp -d "$WORK/selfhost-build.XXXXXX")"
SRC="$RUN/src"
OUT="$RUN/out"
mkdir -p "$SRC" "$OUT"
echo "build-image: $SHA → run folder $RUN"

git --git-dir="$HUB" archive "$SHA" | tar -x -C "$SRC"
if [ -n "${INSTALLED_TREE:-}" ]; then
  cmp -s "$INSTALLED_TREE/pnpm-lock.yaml" "$SRC/pnpm-lock.yaml" ||
    { echo "build-image: $INSTALLED_TREE/pnpm-lock.yaml differs from $SHA's" >&2; exit 2; }
  (cd "$INSTALLED_TREE" && find . -path ./.git -prune -o -name node_modules -type d -prune -print) |
    while read -r d; do
      mkdir -p "$SRC/$(dirname "$d")"
      cp -al "$INSTALLED_TREE/$d" "$SRC/$d"
    done
  echo "build-image: node_modules hard-linked from $INSTALLED_TREE"
else
  (cd "$SRC" && pnpm install "${INSTALL_FLAGS[@]}")
fi

# The infra config comes from THIS commit's metadata, so a new database, topic or secret is never missed.
(cd "$SRC" && node infra/selfhost/gen-infra-config.mjs --out "$OUT" "$@")
ENV_NAME="$(cat "$OUT/env-name")"
[ "$ENV_NAME" = "$WANT_ENV_NAME" ] ||
  { echo "build-image: REFUSED: gen-infra-config.mjs wrote '$ENV_NAME', not exactly $WANT_ENV_NAME for the $STACK stack" >&2; exit 2; }
echo "build-image: environment name $ENV_NAME (both images)"

# Self-contained services/node_modules (production closure only), before Encore copies the app root.
node "$HERE/scripts/prod-node-modules.mjs" "$SRC"

# Migration image: the plan, the files it names (same paths as under services/), the runner.
CTX="$RUN/migrate-ctx"
mkdir -p "$CTX/services"
cp "$HERE/migrate.sh" "$HERE/Dockerfile.migrate" "$CTX/"
cp "$OUT/migrations.tsv" "$OUT/env-name" "$CTX/"
cut -f3 "$OUT/migrations.tsv" | while read -r f; do
  mkdir -p "$CTX/services/$(dirname "$f")"
  cp "$SRC/services/$f" "$CTX/services/$f"
done
docker build -q -f "$CTX/Dockerfile.migrate" -t "$MIG_IMG" "$CTX" >/dev/null
echo "build-image: migration image $MIG_IMG ($(wc -l <"$OUT/migrations.tsv") migrations)"

# No test code or test fixture in the production image: `encore build docker` copies the whole app root.
# After the infra config and the migration files are taken (they read nothing stripped here).
node "$HERE/scripts/strip-tests.mjs" "$SRC/services"

T0=$(date +%s)
(cd "$SRC/services" && encore build docker --config "$OUT/infra-config.json" --base "$BASE_IMAGE" "$APP_IMG" </dev/null)
docker image inspect "$APP_IMG" >/dev/null 2>&1 || { echo "build-image: encore build docker made no image $APP_IMG" >&2; exit 1; }
echo "build-image: backend image built in $(($(date +%s) - T0)) s"

BYTES=$(docker image inspect "$APP_IMG" --format '{{.Size}}')
echo "IMAGE $APP_IMG $BYTES $(numfmt --to=iec "$BYTES" 2>/dev/null || echo "${BYTES}B")"
ecr_tags "$SHA"

# The image's own file list (every layer, flattened), checked for test code and test fixtures.
CID=$(docker create "$APP_IMG")
docker export "$CID" | tar -t >"$OUT/image-files.txt"
docker rm "$CID" >/dev/null
node "$HERE/scripts/strip-tests.mjs" --check "$OUT/image-files.txt"

# The compose stack reads the bucket list (minio-init) and the scheduler's crontab (scheduler);
# image-files.txt is what src/__tests__/image-contents.test.ts checks.
mkdir -p "$HERE/out"
cp "$OUT/buckets.tsv" "$OUT/crons.json" "$OUT/infra-config.json" "$OUT/scheduler.crontab" \
  "$OUT/image-files.txt" "$HERE/out/"

if [ "${KEEP_RUN:-0}" = "1" ]; then
  echo "build-image: kept $RUN"
else
  case "$RUN" in "$WORK"/selfhost-build.*) rm -rf -- "${RUN:?}" ;; esac
fi
