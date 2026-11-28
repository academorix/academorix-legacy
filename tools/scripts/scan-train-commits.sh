#!/usr/bin/env bash
# Re-scan every commit of a train with gitleaks, after a canary (CTO hook ruling 28 Nov, ACA-2654). A never-skip
# step of the box-green gate: tools/scripts/full-checks.sh secrets runs it first, and the box gate runs that.
#
#   tools/scripts/scan-train-commits.sh <base> <tip>   every commit in base..tip (base must be an ancestor of tip)
#   SECRETS_BASE=<sha> tools/scripts/scan-train-commits.sh
#                                                      the train: HEAD's commits on none of the bases in
#                                                      SECRETS_BASE, which must be immutable 40-hex commit shas
#
# The train scope never trusts a ref: a branch head (origin/development, main ...) can be moved by anyone who can
# write to the clone, and a base moved to the tip leaves the range empty, so every commit passes unscanned. Without
# SECRETS_BASE, or with a ref or a short sha in it, the scan is refused (exit 2). The box-green step passes the sha
# of the base the train was built on, read where an agent cannot move it (CTO hook ruling 28 Nov).
#
# The box runs the BASE's copy of this script, never the train's: tools/scripts/full-checks.sh secrets extracts it
# (git cat-file blob <base>:tools/scripts/scan-train-commits.sh) into a temp folder and runs that, and the box step
# itself runs the base's full-checks.sh the same way:
#   base=<40-hex>; t="$(mktemp -d)"
#   GIT_NO_REPLACE_OBJECTS=1 git cat-file blob "$base:tools/scripts/full-checks.sh" >"$t/full-checks.sh"
#   FULL_CHECKS_ROOT="$PWD" SECRETS_BASE="$base" bash "$t/full-checks.sh" secrets
# A train that changes this script, ci/scripts/secret-scan.sh, tools/scripts/full-checks.sh, mise.toml, lefthook.yml,
# tools/scripts/git-hooks.mjs or .github/workflows/full-checks.yml is held as REVIEW (exit 4) like a rule change.
#
# Threat model: TRAIN CONTENT and stray or accidental repository, hub or environment state (a config key, an
# attributes file, a graft, a shallow file, a replace ref, a GIT_* variable) must not make this scan pass a commit it
# did not read. A deliberately hostile shell user on the box is out of scope: they can change the box step itself.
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
# Every git and gitleaks call that reads the history runs in a SCRATCH git folder: a fresh bare repository whose
# objects/info/alternates points at the repository's objects, so it reads the same commits through none of the
# repository's state: no config (GIT_CONFIG_NOSYSTEM=1, GIT_CONFIG_GLOBAL=/dev/null, an empty HOME), no attributes
# (GIT_ATTR_NOSYSTEM=1, no info/ folder), no grafts, no shallow file, no replace refs (GIT_NO_REPLACE_OBJECTS=1), no
# GIT_* variable but its own GIT_DIR (env -i). The log options say --text --no-color --no-textconv --no-ext-diff
# anyway. A repository that is shallow or has info/grafts is refused outright (exit 3): its history is not what the
# train carries. gitleaks' own output is checked too: any ERR line, or a commit count other than the one the same
# `git log -p` gives (1 for a commit whose patch has a hunk, 0 for one without: a message-only, mode-only, pure-rename
# or delete-only commit), is a broken scan (exit 3), never a pass.
#
# The rules are the BASE's (with <base> <tip>: that base; in train scope: the first base): its .gitleaks.toml and its
# .gitleaksignore, read from the commit, so a train cannot allowlist or fingerprint its own finding. When the base has
# no .gitleaks.toml the tip's is used; when it has no .gitleaksignore no fingerprint applies (a train never brings its
# own). gitleaks runs from an empty folder against the scratch git folder (GIT_DIR), so the .gitleaksignore of the
# checked-out tree is never read. Every commit in the range that changes a REVIEW path (the rule files, the scanners,
# the hooks and the gate, listed in review_paths below) is printed as REVIEW (sha and path) and the step exits 4
# ("owner review needed"), even when no commit has a finding, until the owner has read each such change and lists its
# sha in SECRETS_REVIEW_OK.
#
# What a train cannot hide behind:
#   - an inline `gitleaks:allow` comment: --ignore-gitleaks-allow on every gitleaks call (an accepted finding is a
#     narrow entry in the base's .gitleaks.toml);
#   - `git replace`: GIT_NO_REPLACE_OBJECTS=1, so every git command here (gitleaks' own included) reads the commit
#     that is really there, not its replacement;
#   - a `-diff` attribute (a bare clone applies HEAD's .gitattributes to `git log -p`): --text in the log options;
#   - a textconv or an external diff: --no-textconv --no-ext-diff, and no config in the scratch folder.
#
# Known gaps: gitleaks skips binary files (a file with a NUL byte in it), and it never reads author / committer names
# or file paths (only the diff's lines and, here, the message). A token in any of them is found neither by the
# pre-commit hook (gitleaks protect --staged), nor by this per-commit scan, nor by ci/scripts/secret-scan.sh.
#
# Output names commit shas, paths of the rule files and rule ids only, never a value.
#
# Environment
#   SECRETS_BASE        the bases of the train scope: immutable 40-hex commit shas, space separated (required there)
#   SECRETS_REVIEW_OK   owner-only: the full shas (space separated) of the REVIEW commits the owner has read; any
#                       REVIEW commit not listed exits 4
#   SECRET_SCAN_CONFIG  the gitleaks config, in place of the base's .gitleaks.toml (.gitleaksignore stays the base's)
#   GITLEAKS            the gitleaks binary; default: gitleaks on PATH, else `mise which gitleaks` (mise.toml pin)
#   SCAN_JOBS           commits scanned at once (default 4)
#
# Exit 0: canary flagged, no finding, no REVIEW left. 1: a commit has a finding. 2: usage, a base or tip that is not a
# commit, a base that is not an ancestor of the tip, a train scope without immutable shas in SECRETS_BASE, a
# SECRETS_REVIEW_OK entry that is not a full sha, no gitleaks config. 3: the scanner is broken or missing (canary not
# flagged, no gitleaks, gitleaks failed, logged an error or scanned another count on a commit, a git call failed), or
# the repository is shallow or has info/grafts. 4: no finding, but a commit changes a REVIEW path and
# SECRETS_REVIEW_OK does not list it (owner review needed). 3 wins over 1, and 1 over 4.
set -uo pipefail
# Read what is really there: a replace ref would show another commit's content under this commit's sha.
export GIT_NO_REPLACE_OBJECTS=1

# The files of the secret scan, the hooks and the gate: a train changing one is the owner's call (REVIEW, exit 4).
review_paths=(.gitleaks.toml .gitleaksignore tools/scripts/scan-train-commits.sh ci/scripts/secret-scan.sh
  tools/scripts/full-checks.sh mise.toml lefthook.yml tools/scripts/git-hooks.mjs .github/workflows/full-checks.yml)

# The git log options of every patch read: what gitleaks scans and what the expected count is read from.
log_opts="--text --no-color --no-textconv --no-ext-diff --diff-merges=first-parent"

# Run "$@" with GIT_DIR=$1 and nothing else from the user, the repository or the machine that changes what git prints.
isolated() {
  local dir="$1"
  shift
  env -i PATH="$PATH" HOME="$SCAN_HOME" XDG_CONFIG_HOME="$SCAN_HOME/.config" LC_ALL=C TZ=UTC \
    GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ATTR_NOSYSTEM=1 GIT_NO_REPLACE_OBJECTS=1 \
    GIT_TERMINAL_PROMPT=0 GIT_DIR="$dir" "$@"
}

# gitleaks logged an error (ERR / FTL), the way it reports a git failure it otherwise scans past.
logged_error() { grep -Eq '(^|[[:space:]])(ERR|FTL)([[:space:]]|$)' "$@"; }

# The commit count gitleaks reported ("N commits scanned."), or nothing.
scanned_count() { sed -n 's/.*[^0-9]\([0-9][0-9]*\) commits scanned.*/\1/p' "$1" | tail -n 1; }

# The commits of a `git log -p` that gitleaks counts: a commit with a hunk in a file it does not delete (gitleaks skips
# deleted files and counts a commit when it scans a fragment of it). Commit lines are "commit <sha>" (tformat).
hunk_commits() {
  awk '/^commit [0-9a-f]+$/ { c = $2; del = 0; next }
       /^diff --git / { del = 0; next }
       /^deleted file mode / { del = 1; next }
       /^@@ / { if (!del && c != "" && !(c in seen)) { seen[c] = 1; n++ } }
       END { print n + 0 }' "$1"
}

# One commit, run by the scan below through xargs: --one <scratch-git-dir> <sha> <out-prefix>. The patch report goes to
# <out>.json, the message report to <out>.msg.json, each with its .log and exit code (.rc); <out>.bad says why the scan
# of this commit cannot be trusted.
if [ "${1:-}" = "--one" ]; then
  gitdir="$2" sha="$3" out="$4"
  cd "$SCAN_EMPTY" || exit 3
  bad() { printf '%s\n' "$*" >>"$out.bad"; }
  # shellcheck disable=SC2086 # log_opts: flags only, split on purpose
  isolated "$gitdir" git log -1 -p $log_opts --format='tformat:commit %H' "$sha" >"$out.patch" 2>"$out.patch.err" ||
    bad "git log -p failed"
  [ -s "$out.patch.err" ] && bad "git log -p wrote to stderr"
  expected="$(hunk_commits "$out.patch")"
  isolated "$gitdir" "$SCAN_GITLEAKS" git --config "$SCAN_CONFIG" --gitleaks-ignore-path "$SCAN_IGNORE" \
    --ignore-gitleaks-allow --redact --no-banner --no-color --report-format json --report-path "$out.json" \
    --log-opts="-1 $log_opts $sha" "$SCAN_EMPTY" >"$out.log" 2>&1
  echo "$?" >"$out.rc"
  logged_error "$out.log" && bad "gitleaks logged an error (patch)"
  count="$(scanned_count "$out.log")"
  [ "$count" = "$expected" ] || bad "gitleaks scanned ${count:-no} commit(s), git log -p has ${expected}"
  if isolated "$gitdir" git log -1 --format=%B "$sha" >"$out.msg" 2>"$out.msg.err"; then
    [ -s "$out.msg.err" ] && bad "git log --format=%B wrote to stderr"
  else
    bad "git log --format=%B failed"
  fi
  isolated "$gitdir" "$SCAN_GITLEAKS" stdin --config "$SCAN_CONFIG" --gitleaks-ignore-path "$SCAN_IGNORE" \
    --ignore-gitleaks-allow --redact --no-banner --no-color --report-format json --report-path "$out.msg.json" \
    <"$out.msg" >"$out.msg.log" 2>&1
  echo "$?" >"$out.msg.rc"
  logged_error "$out.msg.log" && bad "gitleaks logged an error (message)"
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

broken() {
  echo "scan-train-commits: SCANNER BROKEN: $*" >&2
  exit 3
}

# Immutable shas only, checked before anything is read: a ref can be moved to the tip, which empties the range.
full_sha() { [ "${#1}" -eq 40 ] && [ -z "${1//[0-9a-f]/}" ]; }
bases=()
if [ "$#" -eq 0 ]; then
  for ref in ${SECRETS_BASE:-}; do
    full_sha "$ref" || {
      echo "scan-train-commits: SECRETS_BASE names $ref, which is not a full 40-hex commit sha: refused (a ref can be moved; pass the base's full sha)" >&2
      exit 2
    }
    bases+=("$ref")
  done
  [ "${#bases[@]}" -gt 0 ] || {
    echo "scan-train-commits: the train scope needs SECRETS_BASE=<the base's 40-hex sha> (refs are never trusted: they can be moved), or pass <base> <tip>" >&2
    exit 2
  }
fi

# The REVIEW commits the owner has read (owner-only): full shas, so no prefix can stand for another commit.
review_ok=" "
for sha in ${SECRETS_REVIEW_OK:-}; do
  full_sha "$sha" || {
    echo "scan-train-commits: SECRETS_REVIEW_OK names $sha, which is not a full 40-hex commit sha" >&2
    exit 2
  }
  review_ok="${review_ok}${sha} "
done

repo="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "scan-train-commits: not inside a git repository" >&2
  exit 2
}
cd "$repo" || exit 2
common="$(git rev-parse --path-format=absolute --git-common-dir)" || broken "git rev-parse --git-common-dir failed"
[ -d "$common/objects" ] || broken "no objects folder at $common/objects"
# A shallow file or a grafts file rewrites which commits git says the history holds (the hidden ones are never
# scanned): refused outright, whatever the scratch folder would read.
if [ -e "$common/shallow" ] || [ "$(git rev-parse --is-shallow-repository 2>/dev/null)" != "false" ]; then
  broken "the repository is shallow (or git cannot say it is not): its history is not the train's; refused"
fi
[ ! -e "$common/info/grafts" ] || broken "the repository has info/grafts, which rewrite its history: refused"

work="$(mktemp -d "${TMPDIR:-/tmp}/scan-train-commits.XXXXXX")" || exit 3
# shellcheck disable=SC2064 # expand now: the folder of this run
trap "rm -rf '$work'" EXIT
mkdir -p "$work/empty" "$work/rules" "$work/c" "$work/home/.config" || exit 3
export SCAN_HOME="$work/home" SCAN_EMPTY="$work/empty"

# The scratch git folder: the repository's objects through alternates, none of its state.
scratch="$work/repo.git"
isolated "$scratch" git init -q --bare --template= >/dev/null 2>"$work/init.err" || broken "could not make the scratch git folder"
mkdir -p "$scratch/objects/info" || exit 3
printf '%s\n' "$common/objects" >"$scratch/objects/info/alternates" || exit 3
[ ! -e "$scratch/info" ] || broken "the scratch git folder has an info folder"
sgit() { isolated "$scratch" git "$@"; }
commit_in_scratch() { sgit rev-parse --verify --quiet "${1}^{commit}" 2>/dev/null; }
# A ref or sha resolved once in the repository, then read through the scratch folder: its sha, or a failure.
commit_sha() {
  local sha
  sha="$(git rev-parse --verify --quiet "${1}^{commit}")" || return 1
  commit_in_scratch "$sha"
}

# --- the range --------------------------------------------------------------------------------------------------
if [ "$#" -eq 2 ]; then
  # The two arguments may be refs: resolved here once, then only their shas are used.
  base="$(commit_sha "$1")" || {
    echo "scan-train-commits: base $1 is not a commit here" >&2
    exit 2
  }
  tip="$(commit_sha "$2")" || {
    echo "scan-train-commits: tip $2 is not a commit here" >&2
    exit 2
  }
  sgit merge-base --is-ancestor "$base" "$tip" || {
    echo "scan-train-commits: base $1 is not an ancestor of tip $2: refused (base..tip would leave out commits)" >&2
    exit 2
  }
  range=("$tip" --not "$base")
  label="$1..$2"
  rules_base="$base"
else
  for ref in "${bases[@]}"; do
    commit_in_scratch "$ref" >/dev/null || {
      echo "scan-train-commits: SECRETS_BASE names $ref, which is not a commit here" >&2
      exit 2
    }
  done
  tip="$(commit_sha HEAD)" || broken "HEAD is not a commit the scratch folder can read"
  range=("$tip" --not "${bases[@]}")
  label="HEAD on none of ${bases[*]}"
  rules_base="${bases[0]}"
fi

# gitleaks, fail closed: GITLEAKS, then one on PATH, then mise's install (the hook's order). Every scan runs gitleaks
# from an empty folder, where mise's shim finds no mise.toml and fails, so a candidate must run THERE: a shim on PATH
# gives way to the binary it points at (`mise which gitleaks`, read here in the repository, beside mise.toml).
runs_there() { (cd "$SCAN_EMPTY" && isolated "$scratch" "$1" version >/dev/null 2>&1); }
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
in_commit() { sgit cat-file -e "$1:$2" 2>/dev/null; }
blob_of() { sgit cat-file blob "$1:$2" >"$3" 2>"$work/blob.err" && [ ! -s "$work/blob.err" ]; }
if [ -n "${SECRET_SCAN_CONFIG:-}" ]; then
  config="$(absolute "$SECRET_SCAN_CONFIG")"
  config_from="SECRET_SCAN_CONFIG"
elif in_commit "$rules_base" .gitleaks.toml; then
  config="$work/rules/gitleaks.toml"
  blob_of "$rules_base" .gitleaks.toml "$config" || broken "could not read the base's .gitleaks.toml"
  config_from="the base's .gitleaks.toml ($rules_base)"
elif in_commit "$tip" .gitleaks.toml; then
  config="$work/rules/gitleaks.toml"
  blob_of "$tip" .gitleaks.toml "$config" || broken "could not read the tip's .gitleaks.toml"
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
  blob_of "$rules_base" .gitleaksignore "$ignore" || broken "could not read the base's .gitleaksignore"
  ignore_from="the base's .gitleaksignore ($rules_base)"
else
  : >"$ignore"
  ignore_from="none (the base has no .gitleaksignore)"
fi
echo "scan-train-commits: rules: config from ${config_from}; fingerprints from ${ignore_from}"

export SCAN_GITLEAKS="$gitleaks" SCAN_CONFIG="$config" SCAN_IGNORE="$ignore"

# The rule ids of redacted JSON reports, space separated (empty when they have none).
rules_of() {
  local file
  for file in "$@"; do
    [ -f "$file" ] && grep -o '"RuleID": *"[^"]*"' "$file"
  done | sed 's/.*"\([^"]*\)"$/\1/' | sort -u | tr '\n' ' ' | sed 's/ $//'
}

# gitleaks' and git's own error lines (never a finding: findings are printed only with -v, which is not passed).
errors_of() {
  cat "$@" 2>/dev/null | grep -E 'ERR|FTL|[Ee]rror|fatal|hint|commits scanned' | head -n 8 | sed 's/^/    /' >&2
}

# A --one run that cannot be trusted: its .bad reasons, and the logs, on stderr.
untrusted() {
  [ -s "$1.bad" ] || return 1
  sed 's/^/    /' "$1.bad" >&2
  errors_of "$1.log" "$1.msg.log" "$1.patch.err" "$1.msg.err"
  return 0
}

# --- the canary -------------------------------------------------------------------------------------------------
canary="$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom 2>/dev/null | head -c 36)"
[ "${#canary}" -eq 36 ] || broken "could not make a canary token"
canary="gh""p_${canary}"

printf 'deploy_token = "%s"\n' "$canary" |
  (cd "$SCAN_EMPTY" && isolated "$scratch" "$gitleaks" stdin --config "$config" --gitleaks-ignore-path "$ignore" \
    --ignore-gitleaks-allow --redact --no-banner --no-color --report-format json \
    --report-path "$work/canary-stdin.json") >"$work/canary-stdin.log" 2>&1
stdin_rules="$(rules_of "$work/canary-stdin.json")"
if [ -z "$stdin_rules" ] || logged_error "$work/canary-stdin.log"; then
  errors_of "$work/canary-stdin.log"
  broken "gitleaks stdin did not flag the canary token cleanly with ${config_from}"
fi

# The canary repository is itself a scratch git folder: bare, no template, built with plumbing in the same isolation.
canary_repo="$work/canary.git"
canary_git() {
  isolated "$canary_repo" env GIT_AUTHOR_NAME=canary GIT_AUTHOR_EMAIL=canary@example.invalid \
    GIT_COMMITTER_NAME=canary GIT_COMMITTER_EMAIL=canary@example.invalid git "$@"
}
{
  canary_git init -q --bare --template= >/dev/null &&
    blob="$(printf 'deploy_token = "%s"\n' "$canary" | canary_git hash-object -w --stdin)" &&
    tree="$(printf '100644 blob %s\tcanary.txt\n' "$blob" | canary_git mktree)" &&
    patch_sha="$(canary_git commit-tree "$tree" -m "canary")" &&
    msg_sha="$(canary_git commit-tree "$tree" -p "$patch_sha" -m "canary: deploy_token = \"$canary\"")"
} 2>"$work/canary.err" || broken "could not build the canary repository"
bash "$self" --one "$canary_repo" "$patch_sha" "$work/canary-git"
git_rules="$(rules_of "$work/canary-git.json")"
if untrusted "$work/canary-git" || [ -z "$git_rules" ]; then
  errors_of "$work/canary-git.log"
  broken "the per-commit patch scan (gitleaks git) did not flag the canary commit cleanly with ${config_from}"
fi
bash "$self" --one "$canary_repo" "$msg_sha" "$work/canary-msg"
msg_rules="$(rules_of "$work/canary-msg.msg.json")"
if untrusted "$work/canary-msg" || [ -z "$msg_rules" ]; then
  errors_of "$work/canary-msg.msg.log"
  broken "the per-commit message scan (gitleaks stdin) did not flag the canary commit message cleanly with ${config_from}"
fi
echo "scan-train-commits: canary flagged (stdin: ${stdin_rules}; patch: ${git_rules}; message: ${msg_rules}); the scanner works"

# --- the commits ------------------------------------------------------------------------------------------------
sgit rev-list --reverse "${range[@]}" >"$work/commits" 2>"$work/rev-list.err" && [ ! -s "$work/rev-list.err" ] ||
  broken "git rev-list failed on ${label}"
total="$(wc -l <"$work/commits" | tr -d ' ')"
echo "scan-train-commits: ${total} commit(s) in ${label}, each scanned on its own (patch and message)"

# A change to the scan's own files is the owner's call: name it, whatever the verdict, and hold the train (exit 4)
# until the owner lists the sha in SECRETS_REVIEW_OK.
reviews=0 pending=()
while read -r sha; do
  if parent="$(sgit rev-parse --verify --quiet "${sha}^1")"; then
    changed="$(sgit diff-tree -r --name-only --no-commit-id "$parent" "$sha" -- "${review_paths[@]}")" ||
      broken "git diff-tree failed on $sha"
  else
    changed="$(sgit diff-tree -r --root --name-only --no-commit-id "$sha" -- "${review_paths[@]}")" ||
      broken "git diff-tree failed on $sha"
  fi
  [ -n "$changed" ] || continue
  case "$review_ok" in
  *" $sha "*) state="read by the owner (SECRETS_REVIEW_OK)" ;;
  *)
    state="owner review needed"
    pending+=("$sha")
    ;;
  esac
  for path in $changed; do
    echo "REVIEW   $sha  changes $path (a secret-scan rule, scanner, hook or gate file; this scan used the base's rules and scanner; ${state})"
    reviews=$((reviews + 1))
  done
done <"$work/commits"

if [ "$total" -gt 0 ]; then
  xargs -P "${SCAN_JOBS:-4}" -I{} bash "$self" --one "$scratch" {} "$work/c/{}" <"$work/commits"
fi

findings=() errors=()
while read -r sha; do
  rc="$(cat "$work/c/$sha.rc" 2>/dev/null || echo missing)"
  msg_rc="$(cat "$work/c/$sha.msg.rc" 2>/dev/null || echo missing)"
  rules="$(rules_of "$work/c/$sha.json" "$work/c/$sha.msg.json")"
  if [ -n "$rules" ]; then
    echo "FINDING  $sha  rules: $rules"
    findings+=("$sha")
  fi
  if untrusted "$work/c/$sha"; then
    echo "ERROR    $sha  the scan of this commit cannot be trusted (reasons above)" >&2
    errors+=("$sha")
  elif [ -z "$rules" ] && { [ "$rc" != "0" ] || [ "$msg_rc" != "0" ]; }; then
    echo "ERROR    $sha  gitleaks exit $rc (patch) / $msg_rc (message) and no finding" >&2
    errors_of "$work/c/$sha.log" "$work/c/$sha.msg.log"
    errors+=("$sha")
  fi
done <"$work/commits"

if [ "${#errors[@]}" -gt 0 ]; then
  broken "gitleaks failed on ${#errors[@]} commit(s): ${errors[*]}"
fi
if [ "$reviews" -gt 0 ]; then
  echo "scan-train-commits: ${reviews} change(s) to the scan's rule, scanner, hook or gate files in the range: REVIEW them"
fi
if [ "${#findings[@]}" -gt 0 ]; then
  echo "scan-train-commits: ${#findings[@]} of ${total} commit(s) carry a finding: ${findings[*]}"
  echo "A test fixture: an obviously fake value (fake-...). A real secret: rotate it; the commit must not land."
  exit 1
fi
if [ "${#pending[@]}" -gt 0 ]; then
  echo "scan-train-commits: ${total} commit(s) clean, but OWNER REVIEW NEEDED: ${pending[*]} change the scan's rule, scanner, hook or gate files."
  echo "The owner reads each change, then reruns with SECRETS_REVIEW_OK=\"<those shas>\" (owner-only)."
  exit 4
fi
echo "scan-train-commits: ${total} commit(s) clean"
