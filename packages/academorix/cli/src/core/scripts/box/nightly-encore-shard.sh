#!/usr/bin/env bash
# nightly-encore-shard.sh — run ONE shard of the nightly full backend suite with the ACA-2934 subscriber guard in
# fail mode, then keep that shard's offender list (ACA-2934 r3; apps/academorix/docs/src/internal/runbooks/ci.md section 8b).
#
#   nightly-encore-shard.sh [--dry-run] [--worktree DIR] <i/n> <OUT> [-- <prefix…>]
#
# 1. Runs `ACA_2934_SUBSCRIBER_GUARD=fail VITEST_SHARD="<i/n>" <prefix…> encore test` in DIR/services. The prefix is
#    optional and passed in by the caller (on box 1: `/usr/local/bin/box-heavy -- mise exec --`); nothing here is
#    hard-coded to a box path.
# 2. Copies DIR/services/.test-subscriptions-report.json to OUT/subscriber-guard-<i>.json, but only when this run wrote
#    it (a list older than the run is stale and is not copied).
# 3. Exits with `encore test`'s exit code. A missing or stale list is a warning on stderr, never a new failure.
#
# DIR defaults to the checkout this script sits in (two folders up). OUT must be an absolute path other than `/`
# with no `..`; it is created when missing. --dry-run prints the command and the copy and runs neither.
# Nothing is deleted: the script never removes a file or a folder.
set -euo pipefail

usage() {
  echo "usage: nightly-encore-shard.sh [--dry-run] [--worktree DIR] <i/n> <OUT> [-- <prefix…>]" >&2
  exit 2
}
fail() {
  echo "nightly-encore-shard: $*" >&2
  exit 2
}

dry_run=0
root=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) dry_run=1; shift ;;
    --worktree) [ $# -ge 2 ] || usage; root="$2"; shift 2 ;;
    --) usage ;;
    -*) usage ;;
    *) break ;;
  esac
done
[ $# -ge 2 ] || usage
shard="$1"
out="$2"
shift 2
prefix=()
if [ $# -gt 0 ]; then
  [ "$1" = -- ] || usage
  shift
  prefix=("$@")
fi

# The shard: "i/n" with 1 <= i <= n.
[[ "$shard" =~ ^([1-9][0-9]*)/([1-9][0-9]*)$ ]] || fail "shard must look like 1/4, got '$shard'"
index="${BASH_REMATCH[1]}"
total="${BASH_REMATCH[2]}"
[ "$index" -le "$total" ] || fail "shard index $index is above the shard count $total"

# OUT: non-empty, absolute, not /, no `..`, and not a file.
[ -n "$out" ] || fail "OUT is empty"
case "$out" in
  /*) ;;
  *) fail "OUT must be an absolute path, got '$out'" ;;
esac
while [ "${out%/}" != "$out" ]; do out="${out%/}"; done
[ -n "$out" ] || fail "OUT must not be /"
case "/$out/" in */../* | */./*) fail "OUT must not hold . or .. parts, got '$out'" ;; esac
[ ! -e "$out" ] || [ -d "$out" ] || fail "OUT exists and is not a folder: $out"

# The checkout: defaults to the one this script sits in; must hold services/encore.app.
if [ -z "$root" ]; then
  root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
fi
[ -d "$root" ] || fail "worktree is not a folder: $root"
root="$(cd "$root" && pwd -P)"
[ "$root" != / ] || fail "worktree must not be /"
services="$root/services"
[ -f "$services/encore.app" ] || fail "no services/encore.app under $root"

report="$services/.test-subscriptions-report.json"
target="$out/subscriber-guard-$index.json"
cmd=("${prefix[@]}" encore test)

if [ "$dry_run" = 1 ]; then
  printf 'cd %q\n' "$services"
  printf 'ACA_2934_SUBSCRIBER_GUARD=fail VITEST_SHARD=%q' "$shard"
  printf ' %q' "${cmd[@]}"
  printf '\n'
  printf 'cp %q %q\n' "$report" "$target"
  exit 0
fi

mtime() { stat -c %Y "$1" 2>/dev/null || stat -f %m "$1"; }

mkdir -p -- "$out"
started="$(date +%s)"
cd "$services"
set +e
ACA_2934_SUBSCRIBER_GUARD=fail VITEST_SHARD="$shard" "${cmd[@]}"
rc=$?
set -e

if [ ! -f "$report" ] || [ -L "$report" ]; then
  echo "nightly-encore-shard: shard $shard wrote no subscriber-guard list ($report); nothing copied" >&2
elif [ "$(mtime "$report")" -lt "$started" ]; then
  echo "nightly-encore-shard: shard $shard: $report is older than this run (stale); not copied" >&2
else
  cp -f -- "$report" "$target"
  echo "nightly-encore-shard: shard $shard subscriber-guard list -> $target"
fi
exit "$rc"
