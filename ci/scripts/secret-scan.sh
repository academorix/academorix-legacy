#!/usr/bin/env bash
# The secret scan (gitleaks, .gitleaks.toml, findings redacted), in two scopes (ACA-2237):
#
#   ci/scripts/secret-scan.sh train   the train's OWN history, then its tree. full-checks.yml's "full-checks secrets"
#                                     job runs this (through tools/scripts/full-checks.sh secrets) on every train.
#   ci/scripts/secret-scan.sh all     every ref the clone has: every branch, tag and fetched pull request head.
#                                     .github/workflows/secrets-all-refs.yml runs it nightly and by hand; it blocks
#                                     no train.
#
# Why two scopes: CI's checkout (fetch-depth 0) fetches every branch on GitHub, and gitleaks' default scans every ref
# it finds. So one fixture on another lane's branch turned every train red (24 Nov, train 20p: a test password in a
# commit that was on no train). A train is judged by what it carries:
#
#   1. history: the commits of HEAD that are on none of the bases (`git log HEAD --not <bases>`, which is the range
#      from the merge base with each base to HEAD). The bases are the branches a train lands on, origin/development
#      and origin/main, whichever the clone has; SECRETS_BASE (refs or shas, space separated) names them instead.
#      Commits that already landed were scanned when their own train ran, and the nightly scan reads them again.
#      With no base in the clone the scan reads all of HEAD's history and says so (never another branch).
#   2. tree: every file HEAD tracks (git archive), so what the train leaves in the repository is clean however old
#      the commit that brought it. Untracked files and node_modules are not read.
#
# A finding is a commit (history) or a path (tree), a rule and a line; the value is redacted. A real secret is
# rotated by its owner. A test fixture gets an obviously fake value (the generic rule skips values with fake, test
# or example in them: `fake-...`), or, when it cannot change, a narrow, commented entry in .gitleaks.toml (an exact,
# anchored value or line for one rule, never a path under src).
#
# An inline `gitleaks:allow` comment never hides a line (--ignore-gitleaks-allow on every scan), a `git replace` never
# swaps a commit's content (GIT_NO_REPLACE_OBJECTS=1), and a `-diff` attribute never turns a line of the train's
# history into "binary" (--text in its log options; CTO hook ruling 28 Nov, ACA-2654). Known gaps: gitleaks skips
# binary files (a NUL byte in the file) and never reads author / committer names or file paths.
#
# Environment
#   SECRETS_BASE        the bases to exclude (train scope); default: origin/development origin/main
#   SECRETS_REPORT      a path for a redacted JSON report (all scope; the nightly workflow uploads it)
#   SECRET_SCAN_CONFIG  the gitleaks config; default: .gitleaks.toml of the scanned repository
#   GITLEAKS            the gitleaks binary; default: gitleaks on PATH (mise.toml pins the version)
#
# Exit 0: no leaks. 1: leaks found or the scan failed. 2: usage, or a SECRETS_BASE ref that does not exist.
set -uo pipefail
# Read what is really there: a replace ref would show another commit's content under this commit's sha.
export GIT_NO_REPLACE_OBJECTS=1

mode="${1:-train}"
case "$mode" in
train | all) ;;
*)
  echo "usage: ci/scripts/secret-scan.sh [train|all]" >&2
  exit 2
  ;;
esac
gitleaks="${GITLEAKS:-gitleaks}"

repo="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "secret-scan: not inside a git repository" >&2
  exit 2
}
cd "$repo" || exit 2
config="${SECRET_SCAN_CONFIG:-$repo/.gitleaks.toml}"
[ -f "$config" ] || {
  echo "secret-scan: no gitleaks config at $config" >&2
  exit 2
}
command -v "$gitleaks" >/dev/null 2>&1 || {
  echo "secret-scan: gitleaks not found (mise install, or GITLEAKS=<path>)" >&2
  exit 1
}

if [ "$(git rev-parse --is-shallow-repository)" = "true" ]; then
  echo "::warning::secret-scan: a shallow clone; only the fetched history is scanned (CI fetches it all)"
fi

scan_history() {
  # $1: the git log options (split on spaces by gitleaks: refs and flags only, no quoting)
  "$gitleaks" git --config "$config" --ignore-gitleaks-allow --redact -v --no-banner --log-opts="--text $1" .
}

train_scope() {
  local bases=() ref missing=0 opts commits
  if [ -n "${SECRETS_BASE:-}" ]; then
    for ref in $SECRETS_BASE; do
      if git rev-parse --verify --quiet "${ref}^{commit}" >/dev/null; then
        bases+=("$ref")
      else
        echo "secret-scan: SECRETS_BASE names $ref, which is not a commit here" >&2
        missing=1
      fi
    done
    [ "$missing" -eq 0 ] || exit 2
  else
    for ref in origin/development origin/main; do
      git rev-parse --verify --quiet "${ref}^{commit}" >/dev/null && bases+=("$ref")
    done
  fi

  if [ "${#bases[@]}" -gt 0 ]; then
    opts="HEAD --not ${bases[*]}"
    commits="$(git rev-list --count HEAD --not "${bases[@]}")"
    echo "secret scan, history: ${commits} commit(s) of HEAD on none of ${bases[*]}"
  else
    opts="HEAD"
    commits="$(git rev-list --count HEAD)"
    echo "::notice::secret-scan: no base branch in this clone (origin/development, origin/main); scanning all ${commits} commit(s) of HEAD, no other branch"
  fi

  local failed=0
  if [ "$commits" -gt 0 ]; then
    scan_history "$opts" || failed=1
  fi

  # The tree HEAD tracks, written out clean (no untracked file, no node_modules) through a throw-away index, so the
  # checkout's own index is untouched and no export-ignore attribute can leave a file out (git archive would). It is
  # scanned with paths relative to the repository root, so the path entries of .gitleaks.toml and the
  # .gitleaksignore of HEAD apply as written.
  local work tree
  work="$(mktemp -d "${TMPDIR:-/tmp}/secret-scan.XXXXXX")" || exit 1
  # shellcheck disable=SC2064 # expand now: the folder of this run
  trap "rm -rf '$work'" EXIT
  tree="$work/tree"
  GIT_INDEX_FILE="$work/index" git read-tree HEAD || exit 1
  GIT_INDEX_FILE="$work/index" git checkout-index --all --prefix="$tree/" || exit 1
  echo "secret scan, tree: the $(git ls-tree -r --name-only HEAD | wc -l | tr -d ' ') file(s) HEAD tracks"
  (cd "$tree" && "$gitleaks" dir . --config "$config" --ignore-gitleaks-allow --redact -v --no-banner) || failed=1
  return "$failed"
}

all_scope() {
  echo "secret scan, every ref: $(git for-each-ref refs/heads refs/remotes refs/tags | wc -l | tr -d ' ') ref(s)"
  "$gitleaks" git --config "$config" --ignore-gitleaks-allow --redact -v --no-banner --log-opts="--all" \
    ${SECRETS_REPORT:+--report-format json --report-path "$SECRETS_REPORT"} .
}

if [ "$mode" = all ]; then all_scope; else train_scope; fi
