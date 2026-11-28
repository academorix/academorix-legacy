#!/usr/bin/env bash
# Re-scan every commit of a train with gitleaks, after a canary (CTO hook ruling 28 Nov, ACA-2654). A never-skip
# step of the box-green gate: tools/scripts/full-checks.sh secrets runs it first, and the box gate runs that.
#
#   tools/scripts/scan-train-commits.sh <base> <tip>   every commit in base..tip (base must be an ancestor of tip)
#   tools/scripts/scan-train-commits.sh                the train: HEAD's commits on none of the bases (SECRETS_BASE,
#                                                      else origin/development origin/main, else the local
#                                                      development main the build box's clone keeps)
#
# Why, beside ci/scripts/secret-scan.sh: while GitHub Actions is skipped the CI re-scan does not run, and a commit
# that reached a branch with its hook bypassed (LEFTHOOK=0, LEFTHOOK_EXCLUDE, LEFTHOOK_BIN, --no-verify, a missing
# lefthook before the fail-closed wrapper) is caught only here. And a scanner that finds nothing proves nothing: a
# broken binary or a config that matches nothing passes every commit. So first the CANARY: a token generated at run
# time (a GitHub token shape, rule github-pat; never written to the repository) goes through gitleaks stdin, through
# the per-commit patch scan (a throw-away repository, one commit made with plumbing, so no hook runs) and through the
# per-commit message scan (a second throw-away commit carrying the token only in its message). If gitleaks does not
# flag it every way, the scanner is broken and the step fails.
#
# Then each commit on its own, two scans whose rule ids merge into one verdict:
#   - the patch: `gitleaks git --log-opts="-1 --diff-merges=first-parent <sha>"`. git mode, not
#     `git show | gitleaks stdin`: stdin carries no path or commit, so the path and commit entries of .gitleaks.toml
#     and the fingerprints in .gitleaksignore would not apply, and a re-recorded allowlisted file would fail every
#     train. A merge is scanned against its first parent.
#   - the message: gitleaks git reads only the diff, never the commit message, so `git log -1 --format=%B <sha> |
#     gitleaks stdin` scans the message with the same rules.
#
# The rules are the BASE's (with <base> <tip>: that base; in train scope: the first base): its .gitleaks.toml and its
# .gitleaksignore, read from the commit, so a train cannot allowlist or fingerprint its own finding. When the base has
# no .gitleaks.toml the tip's is used; when it has no .gitleaksignore no fingerprint applies (a train never brings its
# own). gitleaks runs from an empty folder against the clone's git folder (GIT_DIR), so the .gitleaksignore of the
# checked-out tree is never read. Every commit in the range that changes .gitleaks.toml or .gitleaksignore is printed
# as REVIEW (sha and path): a person reads that change before the train lands.
#
# Known gap: gitleaks skips binary files (a file git treats as binary: a NUL byte in it). A token inside such a file is
# found neither by the pre-commit hook (gitleaks protect --staged), nor by this per-commit scan, nor by
# ci/scripts/secret-scan.sh.
#
# Output names commit shas, paths of the rule files and rule ids only, never a value.
#
# Environment
#   SECRETS_BASE        the bases of the train scope (refs or shas, space separated)
#   SECRET_SCAN_CONFIG  the gitleaks config, in place of the base's .gitleaks.toml (.gitleaksignore stays the base's)
#   GITLEAKS            the gitleaks binary; default: gitleaks on PATH, else `mise which gitleaks` (mise.toml pin)
#   SCAN_JOBS           commits scanned at once (default 4)
#
# Exit 0: canary flagged, no finding. 1: a commit has a finding. 2: usage, a base or tip that is not a commit, a base
# that is not an ancestor of the tip, no gitleaks config. 3: the scanner is broken or missing (canary not flagged, no
# gitleaks, gitleaks failed on a commit).
set -uo pipefail

# One commit, run by the scan below through xargs: --one <git-dir> <sha> <out-prefix>. The patch report goes to
# <out>.json, the message report to <out>.msg.json, each with its .log and exit code (.rc).
if [ "${1:-}" = "--one" ]; then
  gitdir="$2" sha="$3" out="$4"
  cd "$SCAN_EMPTY" || exit 3
  GIT_DIR="$gitdir" "$SCAN_GITLEAKS" git --config "$SCAN_CONFIG" --gitleaks-ignore-path "$SCAN_IGNORE" \
    --redact --no-banner --no-color --report-format json --report-path "$out.json" \
    --log-opts="-1 --diff-merges=first-parent $sha" "$SCAN_EMPTY" >"$out.log" 2>&1
  echo "$?" >"$out.rc"
  git --git-dir="$gitdir" log -1 --format=%B "$sha" 2>"$out.msg.log" |
    "$SCAN_GITLEAKS" stdin --config "$SCAN_CONFIG" --gitleaks-ignore-path "$SCAN_IGNORE" \
      --redact --no-banner --no-color --report-format json --report-path "$out.msg.json" >>"$out.msg.log" 2>&1
  echo "$?" >"$out.msg.rc"
  exit 0
fi

usage() {
  echo "usage: tools/scripts/scan-train-commits.sh [<base> <tip>]" >&2
  exit 2
}
[ "$#" -eq 0 ] || [ "$#" -eq 2 ] || usage

self="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"
start="$PWD"
# A relative path in GITLEAKS or SECRET_SCAN_CONFIG is read from the folder the script was started in.
absolute() { case "$1" in /*) printf '%s\n' "$1" ;; *) printf '%s\n' "$start/$1" ;; esac }
repo="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "scan-train-commits: not inside a git repository" >&2
  exit 2
}
cd "$repo" || exit 2
gitdir="$(git rev-parse --path-format=absolute --git-common-dir)" || exit 2

broken() {
  echo "scan-train-commits: SCANNER BROKEN: $*" >&2
  exit 3
}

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
  git merge-base --is-ancestor "$base" "$tip" || {
    echo "scan-train-commits: base $1 is not an ancestor of tip $2: refused (base..tip would leave out commits)" >&2
    exit 2
  }
  range=("$tip" --not "$base")
  label="$1..$2"
  rules_base="$base"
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
  tip="$(commit_of HEAD)" || exit 2
  range=("$tip" --not "${bases[@]}")
  label="HEAD on none of ${bases[*]}"
  rules_base="$(commit_of "${bases[0]}")" || exit 2
fi

work="$(mktemp -d "${TMPDIR:-/tmp}/scan-train-commits.XXXXXX")" || exit 3
# shellcheck disable=SC2064 # expand now: the folder of this run
trap "rm -rf '$work'" EXIT
mkdir -p "$work/empty" "$work/rules" "$work/c" || exit 3

# gitleaks, fail closed: GITLEAKS, then one on PATH, then mise's install (the hook's order). Every scan runs gitleaks
# from an empty folder, where mise's shim finds no mise.toml and fails, so a candidate must run THERE: a shim on PATH
# gives way to the binary it points at (`mise which gitleaks`, read here in the repository, beside mise.toml).
runs_there() { (cd "$work/empty" && "$1" version >/dev/null 2>&1); }
resolve_gitleaks() {
  local candidate
  if [ -n "${GITLEAKS:-}" ]; then
    candidate="$(cd "$start" && command -v "$GITLEAKS" 2>/dev/null)" || return 1
    case "$candidate" in */*) candidate="$(absolute "$candidate")" ;; esac
    runs_there "$candidate" || return 1
  elif candidate="$(command -v gitleaks 2>/dev/null)" && runs_there "$candidate"; then
    :
  elif command -v mise >/dev/null 2>&1 && candidate="$(mise which gitleaks 2>/dev/null)" &&
    runs_there "$candidate"; then
    :
  else
    return 1
  fi
  printf '%s\n' "$candidate"
}
gitleaks="$(resolve_gitleaks)" || broken "gitleaks not found or does not run (mise install: pinned in mise.toml; or GITLEAKS=<path>)"

# --- the rules: the base's .gitleaks.toml and .gitleaksignore -----------------------------------------------------
in_commit() { git cat-file -e "$1:$2" 2>/dev/null; }
if [ -n "${SECRET_SCAN_CONFIG:-}" ]; then
  config="$(absolute "$SECRET_SCAN_CONFIG")"
  config_from="SECRET_SCAN_CONFIG"
elif in_commit "$rules_base" .gitleaks.toml; then
  config="$work/rules/gitleaks.toml"
  git show "$rules_base:.gitleaks.toml" >"$config" || exit 2
  config_from="the base's .gitleaks.toml ($rules_base)"
elif in_commit "$tip" .gitleaks.toml; then
  config="$work/rules/gitleaks.toml"
  git show "$tip:.gitleaks.toml" >"$config" || exit 2
  config_from="the tip's .gitleaks.toml ($tip; the base has none)"
else
  echo "scan-train-commits: no gitleaks config (neither the base nor the tip has .gitleaks.toml; or SECRET_SCAN_CONFIG)" >&2
  exit 2
fi
[ -f "$config" ] || {
  echo "scan-train-commits: no gitleaks config at $config" >&2
  exit 2
}
ignore="$work/rules/gitleaksignore"
if in_commit "$rules_base" .gitleaksignore; then
  git show "$rules_base:.gitleaksignore" >"$ignore" || exit 2
  ignore_from="the base's .gitleaksignore ($rules_base)"
else
  : >"$ignore"
  ignore_from="none (the base has no .gitleaksignore)"
fi
echo "scan-train-commits: rules: config from ${config_from}; fingerprints from ${ignore_from}"

export SCAN_GITLEAKS="$gitleaks" SCAN_CONFIG="$config" SCAN_IGNORE="$ignore" SCAN_EMPTY="$work/empty"

# The rule ids of redacted JSON reports, space separated (empty when they have none).
rules_of() {
  local file
  for file in "$@"; do
    [ -f "$file" ] && grep -o '"RuleID": *"[^"]*"' "$file"
  done | sed 's/.*"\([^"]*\)"$/\1/' | sort -u | tr '\n' ' ' | sed 's/ $//'
}

# gitleaks' own error lines (never a finding: findings are printed only with -v, which is not passed).
errors_of() {
  grep -hE 'ERR|FTL|[Ee]rror|fatal' "$@" 2>/dev/null | head -n 5 | sed 's/^/    /' >&2
}

# --- the canary -------------------------------------------------------------------------------------------------
canary="$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom 2>/dev/null | head -c 36)"
[ "${#canary}" -eq 36 ] || broken "could not make a canary token"
canary="gh""p_${canary}"

printf 'deploy_token = "%s"\n' "$canary" |
  (cd "$SCAN_EMPTY" && "$gitleaks" stdin --config "$config" --gitleaks-ignore-path "$ignore" --redact --no-banner \
    --no-color --report-format json --report-path "$work/canary-stdin.json") >"$work/canary-stdin.log" 2>&1
stdin_rules="$(rules_of "$work/canary-stdin.json")"
if [ -z "$stdin_rules" ]; then
  errors_of "$work/canary-stdin.log"
  broken "gitleaks stdin did not flag the canary token with ${config_from}"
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
    msg="$(git commit-tree "$tree" -p "$sha" -m "canary: deploy_token = \"$canary\"")" &&
    git update-ref refs/heads/canary "$msg" &&
    printf '%s\n' "$sha" >"$work/canary.sha" &&
    printf '%s\n' "$msg" >"$work/canary-msg.sha"
) || broken "could not build the canary repository"
bash "$self" --one "$canary_repo/.git" "$(cat "$work/canary.sha")" "$work/canary-git"
git_rules="$(rules_of "$work/canary-git.json")"
if [ -z "$git_rules" ]; then
  errors_of "$work/canary-git.log"
  broken "the per-commit patch scan (gitleaks git) did not flag the canary commit with ${config_from}"
fi
bash "$self" --one "$canary_repo/.git" "$(cat "$work/canary-msg.sha")" "$work/canary-msg"
msg_rules="$(rules_of "$work/canary-msg.msg.json")"
if [ -z "$msg_rules" ]; then
  errors_of "$work/canary-msg.msg.log"
  broken "the per-commit message scan (gitleaks stdin) did not flag the canary commit message with ${config_from}"
fi
echo "scan-train-commits: canary flagged (stdin: ${stdin_rules}; patch: ${git_rules}; message: ${msg_rules}); the scanner works"

# --- the commits ------------------------------------------------------------------------------------------------
git rev-list --reverse "${range[@]}" >"$work/commits" || exit 2
total="$(wc -l <"$work/commits" | tr -d ' ')"
echo "scan-train-commits: ${total} commit(s) in ${label}, each scanned on its own (patch and message)"

# A change to the scan's own rule files is a person's call: name it, whatever the verdict.
reviews=0
while read -r sha; do
  if parent="$(git rev-parse --verify --quiet "${sha}^1")"; then
    changed="$(git diff-tree -r --name-only --no-commit-id "$parent" "$sha" -- .gitleaks.toml .gitleaksignore)"
  else
    changed="$(git diff-tree -r --root --name-only --no-commit-id "$sha" -- .gitleaks.toml .gitleaksignore)"
  fi
  for path in $changed; do
    echo "REVIEW   $sha  changes $path (this scan used the base's copy; a person reads the change before it lands)"
    reviews=$((reviews + 1))
  done
done <"$work/commits"

if [ "$total" -gt 0 ]; then
  xargs -P "${SCAN_JOBS:-4}" -I{} bash "$self" --one "$gitdir" {} "$work/c/{}" <"$work/commits"
fi

findings=() errors=()
while read -r sha; do
  rc="$(cat "$work/c/$sha.rc" 2>/dev/null || echo missing)"
  msg_rc="$(cat "$work/c/$sha.msg.rc" 2>/dev/null || echo missing)"
  rules="$(rules_of "$work/c/$sha.json" "$work/c/$sha.msg.json")"
  if [ -n "$rules" ]; then
    echo "FINDING  $sha  rules: $rules"
    findings+=("$sha")
  elif [ "$rc" != "0" ] || [ "$msg_rc" != "0" ]; then
    echo "ERROR    $sha  gitleaks exit $rc (patch) / $msg_rc (message) and no finding" >&2
    errors_of "$work/c/$sha.log" "$work/c/$sha.msg.log"
    errors+=("$sha")
  fi
done <"$work/commits"

if [ "${#errors[@]}" -gt 0 ]; then
  broken "gitleaks failed on ${#errors[@]} commit(s): ${errors[*]}"
fi
if [ "$reviews" -gt 0 ]; then
  echo "scan-train-commits: ${reviews} change(s) to .gitleaks.toml / .gitleaksignore in the range: REVIEW them"
fi
if [ "${#findings[@]}" -gt 0 ]; then
  echo "scan-train-commits: ${#findings[@]} of ${total} commit(s) carry a finding: ${findings[*]}"
  echo "A test fixture: an obviously fake value (fake-...). A real secret: rotate it; the commit must not land."
  exit 1
fi
echo "scan-train-commits: ${total} commit(s) clean"
