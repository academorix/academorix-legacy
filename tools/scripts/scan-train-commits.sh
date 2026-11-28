#!/usr/bin/env bash
# Re-scan every commit of a train with gitleaks, after a canary (CTO hook ruling 28 Nov, ACA-2654). A never-skip
# step of the box-green gate: tools/scripts/full-checks.sh secrets runs it first, and the box gate runs that.
#
#   tools/scripts/scan-train-commits.sh <base> <tip>   every commit in base..tip
#   tools/scripts/scan-train-commits.sh                the train: HEAD's commits on none of the bases (SECRETS_BASE,
#                                                      else origin/development origin/main, else the local
#                                                      development main the build box's clone keeps)
#
# Why, beside ci/scripts/secret-scan.sh: while GitHub Actions is skipped the CI re-scan does not run, and a commit
# that reached a branch with its hook bypassed (LEFTHOOK=0, LEFTHOOK_EXCLUDE, --no-verify, a missing lefthook before
# the fail-closed wrapper) is caught only here. And a scanner that finds nothing proves nothing: a broken binary or a
# config that matches nothing passes every commit. So first the CANARY: a token generated at run time (a GitHub token
# shape, rule github-pat; never written to the repository) goes through gitleaks stdin and through the same per-commit
# scan used below (a throw-away repository, one commit made with plumbing, so no hook runs). If gitleaks does not flag
# it either way, the scanner is broken and the step fails.
#
# Then each commit on its own: `gitleaks git --log-opts="-1 --diff-merges=first-parent <sha>"` with the repository's
# .gitleaks.toml, findings redacted. git mode, not `git show | gitleaks stdin`: stdin carries no path or commit, so
# the path and commit entries of .gitleaks.toml and the fingerprints in .gitleaksignore would not apply, and a
# re-recorded allowlisted file would fail every train. A merge is scanned against its first parent. The commit
# message is part of the patch git log shows, so it is scanned too.
#
# Output names commit shas and rule ids only, never a value.
#
# Environment
#   SECRETS_BASE        the bases of the train scope (refs or shas, space separated)
#   SECRET_SCAN_CONFIG  the gitleaks config; default: .gitleaks.toml of the scanned repository
#   GITLEAKS            the gitleaks binary; default: gitleaks on PATH, else `mise which gitleaks` (mise.toml pin)
#   SCAN_JOBS           commits scanned at once (default 4)
#
# Exit 0: canary flagged, no finding. 1: a commit has a finding. 2: usage, or a base or tip that is not a commit.
# 3: the scanner is broken or missing (canary not flagged, no gitleaks, gitleaks failed on a commit).
set -uo pipefail

# One commit, run by the scan below through xargs: scan_one <repo> <sha> <out-prefix>.
if [ "${1:-}" = "--one" ]; then
  repo="$2" sha="$3" out="$4"
  "$SCAN_GITLEAKS" git --config "$SCAN_CONFIG" --redact --no-banner --no-color \
    --report-format json --report-path "$out.json" \
    --log-opts="-1 --diff-merges=first-parent $sha" "$repo" >"$out.log" 2>&1
  echo "$?" >"$out.rc"
  exit 0
fi

usage() {
  echo "usage: tools/scripts/scan-train-commits.sh [<base> <tip>]" >&2
  exit 2
}
[ "$#" -eq 0 ] || [ "$#" -eq 2 ] || usage

self="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"
repo="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "scan-train-commits: not inside a git repository" >&2
  exit 2
}
cd "$repo" || exit 2
config="${SECRET_SCAN_CONFIG:-$repo/.gitleaks.toml}"
[ -f "$config" ] || {
  echo "scan-train-commits: no gitleaks config at $config" >&2
  exit 2
}

broken() {
  echo "scan-train-commits: SCANNER BROKEN: $*" >&2
  exit 3
}

# gitleaks, fail closed: GITLEAKS, then one on PATH that runs, then mise's install (the hook's order).
resolve_gitleaks() {
  local candidate
  if [ -n "${GITLEAKS:-}" ]; then
    candidate="$(command -v "$GITLEAKS" 2>/dev/null)" || return 1
  elif candidate="$(command -v gitleaks 2>/dev/null)" && "$candidate" version >/dev/null 2>&1; then
    :
  elif command -v mise >/dev/null 2>&1 && candidate="$(mise which gitleaks 2>/dev/null)"; then
    :
  else
    return 1
  fi
  "$candidate" version >/dev/null 2>&1 || return 1
  printf '%s\n' "$candidate"
}
gitleaks="$(resolve_gitleaks)" || broken "gitleaks not found or does not run (mise install: pinned in mise.toml; or GITLEAKS=<path>)"

work="$(mktemp -d "${TMPDIR:-/tmp}/scan-train-commits.XXXXXX")" || exit 3
# shellcheck disable=SC2064 # expand now: the folder of this run
trap "rm -rf '$work'" EXIT

export SCAN_GITLEAKS="$gitleaks" SCAN_CONFIG="$config"

# The rule ids of a redacted JSON report, space separated (empty when it has none).
rules_of() {
  [ -f "$1" ] || return 0
  grep -o '"RuleID": *"[^"]*"' "$1" | sed 's/.*"\([^"]*\)"$/\1/' | sort -u | tr '\n' ' ' | sed 's/ $//'
}

# gitleaks' own error lines (never a finding: findings are printed only with -v, which is not passed).
errors_of() {
  grep -E 'ERR|FTL|[Ee]rror' "$1" 2>/dev/null | head -n 5 | sed 's/^/    /' >&2
}

# --- the canary -------------------------------------------------------------------------------------------------
canary="$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom 2>/dev/null | head -c 36)"
[ "${#canary}" -eq 36 ] || broken "could not make a canary token"
canary="gh""p_${canary}"

printf 'deploy_token = "%s"\n' "$canary" |
  "$gitleaks" stdin --config "$config" --redact --no-banner --no-color \
    --report-format json --report-path "$work/canary-stdin.json" >"$work/canary-stdin.log" 2>&1
stdin_rules="$(rules_of "$work/canary-stdin.json")"
if [ -z "$stdin_rules" ]; then
  errors_of "$work/canary-stdin.log"
  broken "gitleaks stdin did not flag the canary token with $config"
fi

canary_repo="$work/canary-repo"
(
  unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_COMMON_DIR
  export GIT_AUTHOR_NAME=canary GIT_AUTHOR_EMAIL=canary@example.invalid
  export GIT_COMMITTER_NAME=canary GIT_COMMITTER_EMAIL=canary@example.invalid
  git init -q "$canary_repo" && cd "$canary_repo" &&
    blob="$(printf 'deploy_token = "%s"\n' "$canary" | git hash-object -w --stdin)" &&
    git update-index --add --cacheinfo 100644 "$blob" canary.txt &&
    tree="$(git write-tree)" &&
    sha="$(git commit-tree "$tree" -m "canary")" &&
    git update-ref refs/heads/canary "$sha" &&
    printf '%s\n' "$sha" >"$work/canary.sha"
) || broken "could not build the canary repository"
bash "$self" --one "$canary_repo" "$(cat "$work/canary.sha")" "$work/canary-git"
git_rules="$(rules_of "$work/canary-git.json")"
if [ -z "$git_rules" ]; then
  errors_of "$work/canary-git.log"
  broken "the per-commit scan (gitleaks git) did not flag the canary commit with $config"
fi
echo "scan-train-commits: canary flagged (stdin: ${stdin_rules}; per-commit: ${git_rules}); the scanner works"

# --- the range --------------------------------------------------------------------------------------------------
commit_of() { git rev-parse --verify --quiet "${1}^{commit}"; }
if [ "$#" -eq 2 ]; then
  base="$(commit_of "$1")" || {
    echo "scan-train-commits: base $1 is not a commit here" >&2
    exit 2
  }
  tip="$(commit_of "$2")" || {
    echo "scan-train-commits: tip $2 is not a commit here" >&2
    exit 2
  }
  range=("$tip" --not "$base")
  label="$1..$2"
else
  bases=()
  if [ -n "${SECRETS_BASE:-}" ]; then
    for ref in $SECRETS_BASE; do
      commit_of "$ref" >/dev/null || {
        echo "scan-train-commits: SECRETS_BASE names $ref, which is not a commit here" >&2
        exit 2
      }
      bases+=("$ref")
    done
  else
    for ref in origin/development origin/main; do commit_of "$ref" >/dev/null && bases+=("$ref"); done
    if [ "${#bases[@]}" -eq 0 ]; then
      for ref in development main; do commit_of "$ref" >/dev/null && bases+=("$ref"); done
    fi
  fi
  [ "${#bases[@]}" -gt 0 ] || {
    echo "scan-train-commits: no base (origin/development, origin/main, development, main): set SECRETS_BASE or pass <base> <tip>" >&2
    exit 2
  }
  range=(HEAD --not "${bases[@]}")
  label="HEAD on none of ${bases[*]}"
fi

git rev-list --reverse "${range[@]}" >"$work/commits" || exit 2
total="$(wc -l <"$work/commits" | tr -d ' ')"
echo "scan-train-commits: ${total} commit(s) in ${label}, each scanned on its own"
mkdir -p "$work/c"
if [ "$total" -gt 0 ]; then
  xargs -P "${SCAN_JOBS:-4}" -I{} bash "$self" --one "$repo" {} "$work/c/{}" <"$work/commits"
fi

findings=() errors=()
while read -r sha; do
  rc="$(cat "$work/c/$sha.rc" 2>/dev/null || echo missing)"
  rules="$(rules_of "$work/c/$sha.json")"
  if [ -n "$rules" ]; then
    echo "FINDING  $sha  rules: $rules"
    findings+=("$sha")
  elif [ "$rc" != "0" ]; then
    echo "ERROR    $sha  gitleaks exit $rc and no report" >&2
    errors_of "$work/c/$sha.log"
    errors+=("$sha")
  fi
done <"$work/commits"

if [ "${#errors[@]}" -gt 0 ]; then
  broken "gitleaks failed on ${#errors[@]} commit(s): ${errors[*]}"
fi
if [ "${#findings[@]}" -gt 0 ]; then
  echo "scan-train-commits: ${#findings[@]} of ${total} commit(s) carry a finding: ${findings[*]}"
  echo "A test fixture: an obviously fake value (fake-...). A real secret: rotate it; the commit must not land."
  exit 1
fi
echo "scan-train-commits: ${total} commit(s) clean"
