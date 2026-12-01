#!/usr/bin/env bash
# The secret scan (gitleaks, .gitleaks.toml, findings redacted), in two scopes (ACA-2237):
#
#   SECRETS_BASE=<sha> packages/academorix/cli/src/core/scripts/ci/secret-scan.sh train
#                                     the train's OWN history, then its tree. full-checks.yml's "full-checks secrets"
#                                     job runs this (through packages/academorix/cli/src/core/scripts/ci/full-checks.sh secrets, which runs the
#                                     BASE's copy of this script) on every train.
#   packages/academorix/cli/src/core/scripts/ci/secret-scan.sh all     every ref the clone has: every branch, tag and fetched pull request head.
#                                     .github/workflows/secrets-all-refs.yml runs it nightly and by hand; it blocks
#                                     no train.
#
# Why two scopes: CI's checkout (fetch-depth 0) fetches every branch on GitHub, and gitleaks' default scans every ref
# it finds. So one fixture on another lane's branch turned every train red (24 Nov, train 20p: a test password in a
# commit that was on no train). A train is judged by what it carries:
#
#   1. history: the commits of HEAD that are on none of the bases (`git log HEAD --not <bases>`, which is the range
#      from the merge base with each base to HEAD). The bases come ONLY from SECRETS_BASE, as immutable 40-hex commit
#      shas (CTO hook ruling 28 Nov, ACA-2654): a branch ref can be moved to the tip, which empties the range, so a
#      missing SECRETS_BASE, a ref or a short sha is refused (exit 2); full-checks.yml and the box step resolve the
#      shas of origin/development and origin/main. Commits that already landed were scanned when their own train ran,
#      and the nightly scan reads them again. A merge is scanned against its first parent.
#   2. commit objects: each of those commits as stored (`git cat-file commit <sha>`, NUL bytes turned into newlines,
#      then once more with NUL bytes dropped) through gitleaks stdin: the message whatever its `encoding` header says
#      (UTF-16LE, UTF-16, IBM037 over a plain message turn the token into noise for a re-encoding reader), the extra
#      headers and the author / committer names, none of which gitleaks git reads (r6). A finding prints the sha and
#      the rule ids only.
#   3. tree: every file HEAD tracks, written out clean (no untracked file, no node_modules), so what the train leaves
#      in the repository is clean however old the commit that brought it.
#
# Both read the history through a SCRATCH git folder (a fresh bare repository whose objects/info/alternates points at
# the repository's objects) in an environment cleared of every GIT_* variable, config and attributes file, the way
# packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh does: a config key (color.ui, diff.external, a textconv), an attributes file
# (info/attributes, core.attributesFile, the train's own .gitattributes for the tree), a graft, a replace ref or a
# stray variable cannot change what gitleaks reads. A shallow repository or one with info/grafts is refused (exit 3).
# gitleaks' output is checked: an ERR line, a history commit count other than the one the same `git log -p` gives,
# or a tree byte count that is missing, larger than the files written out or zero for a tree that holds bytes, is a
# broken scan (exit 3), never a pass. Any "leaks found:" line gitleaks prints fails the scan whatever its exit code.
# Every git call fails closed.
#
# The rules are the FIRST base's .gitleaks.toml and .gitleaksignore (read from the commit), so a train cannot
# allowlist or fingerprint its own finding; the train's own .gitleaksignore in the tree is renamed before the tree
# scan, so gitleaks does not read it as fingerprints (its text is still scanned).
#
# A finding is a commit (history) or a path (tree), a rule and a line; the value is redacted. A real secret is
# rotated by its owner. A test fixture gets an obviously fake value (the generic rule skips values with fake, test
# or example in them: `fake-...`), or, when it cannot change, a narrow, commented entry in .gitleaks.toml (an exact,
# anchored value or line for one rule, never a path under src).
#
# An inline `gitleaks:allow` comment never hides a line (--ignore-gitleaks-allow on every scan), a `git replace` never
# swaps a commit's content (GIT_NO_REPLACE_OBJECTS=1), and a `-diff` attribute never turns a line of the train's
# history into "binary" (--text in its log options; CTO hook ruling 28 Nov, ACA-2654). Known gaps: gitleaks skips
# binary files (a NUL byte in the file) and never reads file paths; a message whose bytes are in an encoding other than
# its header's and other than UTF-16 / UTF-32 (EBCDIC behind a UTF-8 header) is not read as text.
#
# gitleaks is never chosen by the checkout (train scope; r6): a train can bring a mise config (mise.local.toml,
# .mise.toml, .tool-versions, .config/mise.toml ...) whose gitleaks is a script of its own. So it is GITLEAKS, an
# absolute path (the box step and full-checks.yml pass it), or, unset, the version the BASE's mise.toml pins, named by
# `mise which gitleaks` run in a temp folder that holds only that pin; a gitleaks or mise inside the checkout or its
# git folder, or mise itself (a shim), is refused (exit 3).
#
# Environment
#   SECRETS_BASE        train scope: the bases to exclude, immutable 40-hex commit shas, space separated (required)
#   SECRETS_REPORT      a path for a redacted JSON report (all scope; the nightly workflow uploads it)
#   SECRET_SCAN_CONFIG  the gitleaks config; default: the first base's .gitleaks.toml (train), the repository's (all)
#   GITLEAKS            the gitleaks binary. train: an absolute path outside the checkout; unset, the base's mise.toml
#                       pin through mise in a temp folder (never gitleaks on PATH). all: default gitleaks on PATH
#
# Exit 0: no leaks. 1: leaks found or the scan failed. 2: usage, or a SECRETS_BASE that is missing, not a full sha or
# not a commit. 3 (train): the scan cannot be trusted (a shallow repository, info/grafts, a git call that failed, an
# ERR line or a count gitleaks got wrong, a GITLEAKS that is not absolute, no gitleaks, a gitleaks or mise inside the
# checkout or its git folder).
set -uo pipefail
# Read what is really there: a replace ref would show another commit's content under this commit's sha.
export GIT_NO_REPLACE_OBJECTS=1

mode="${1:-train}"
case "$mode" in
train | all) ;;
*)
  echo "usage: packages/academorix/cli/src/core/scripts/ci/secret-scan.sh [train|all]" >&2
  exit 2
  ;;
esac

repo="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "secret-scan: not inside a git repository" >&2
  exit 2
}
cd "$repo" || exit 2

untrusted() {
  echo "secret-scan: SCAN CANNOT BE TRUSTED: $*" >&2
  exit 3
}

train_scope() {
  local bases=() ref
  for ref in ${SECRETS_BASE:-}; do
    if [ "${#ref}" -ne 40 ] || [ -n "${ref//[0-9a-f]/}" ]; then
      echo "secret-scan: SECRETS_BASE names $ref, which is not a full 40-hex commit sha: refused (a ref can be moved; pass the base's full sha)" >&2
      exit 2
    fi
    bases+=("$ref")
  done
  [ "${#bases[@]}" -gt 0 ] || {
    echo "secret-scan: the train scope needs SECRETS_BASE=<the bases' 40-hex shas> (refs are never trusted: they can be moved)" >&2
    exit 2
  }

  local common work scratch
  common="$(git rev-parse --path-format=absolute --git-common-dir)" || untrusted "git rev-parse --git-common-dir failed"
  [ -d "$common/objects" ] || untrusted "no objects folder at $common/objects"
  if [ -e "$common/shallow" ] || [ "$(git rev-parse --is-shallow-repository 2>/dev/null)" != "false" ]; then
    untrusted "the repository is shallow (or git cannot say it is not): its history is not the train's; refused"
  fi
  [ ! -e "$common/info/grafts" ] || untrusted "the repository has info/grafts, which rewrite its history: refused"

  work="$(mktemp -d "${TMPDIR:-/tmp}/secret-scan.XXXXXX")" || exit 1
  # shellcheck disable=SC2064 # expand now: the folder of this run
  trap "rm -rf '$work'" EXIT
  mkdir -p "$work/empty" "$work/home/.config" "$work/tree" || exit 1
  scratch="$work/repo.git"
  # Run "$@" with GIT_DIR=$1 and nothing from the user, the repository or the machine that changes what git prints.
  isolated() {
    local dir="$1"
    shift
    env -i PATH="$PATH" HOME="$work/home" XDG_CONFIG_HOME="$work/home/.config" LC_ALL=C TZ=UTC \
      GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ATTR_NOSYSTEM=1 GIT_NO_REPLACE_OBJECTS=1 \
      GIT_TERMINAL_PROMPT=0 GIT_DIR="$dir" "$@"
  }
  sgit() { isolated "$scratch" git "$@"; }
  # git, fail closed: a non-zero exit or anything on stderr (a hint, a warning) stops the scan.
  checked() {
    "$@" 2>"$work/git.err" && [ ! -s "$work/git.err" ] || {
      sed 's/^/    /' "$work/git.err" >&2
      untrusted "git failed: ${*:2}"
    }
  }
  logged_error() { grep -Eq '(^|[[:space:]])(ERR|FTL)([[:space:]]|$)' "$@"; }

  checked isolated "$scratch" git init -q --bare --template= >/dev/null
  mkdir -p "$scratch/objects/info" || exit 1
  printf '%s\n' "$common/objects" >"$scratch/objects/info/alternates" || exit 1

  local tip head
  head="$(git rev-parse --verify --quiet 'HEAD^{commit}')" || untrusted "HEAD is not a commit"
  tip="$(sgit rev-parse --verify --quiet "${head}^{commit}")" || untrusted "HEAD is not a commit the scratch folder can read"
  for ref in "${bases[@]}"; do
    sgit rev-parse --verify --quiet "${ref}^{commit}" >/dev/null 2>&1 || {
      echo "secret-scan: SECRETS_BASE names $ref, which is not a commit here" >&2
      exit 2
    }
  done

  # The rules: the first base's .gitleaks.toml and .gitleaksignore (SECRET_SCAN_CONFIG stands in for the config).
  local config ignore="$work/gitleaksignore"
  if [ -n "${SECRET_SCAN_CONFIG:-}" ]; then
    config="$SECRET_SCAN_CONFIG"
    case "$config" in /*) ;; *) config="$repo/$config" ;; esac
  elif sgit cat-file -e "${bases[0]}:.gitleaks.toml" 2>/dev/null; then
    config="$work/gitleaks.toml"
    checked sgit cat-file blob "${bases[0]}:.gitleaks.toml" >"$config"
  else
    echo "secret-scan: the base ${bases[0]} has no .gitleaks.toml (or set SECRET_SCAN_CONFIG)" >&2
    exit 2
  fi
  [ -f "$config" ] || {
    echo "secret-scan: no gitleaks config at $config" >&2
    exit 2
  }
  if sgit cat-file -e "${bases[0]}:.gitleaksignore" 2>/dev/null; then
    checked sgit cat-file blob "${bases[0]}:.gitleaksignore" >"$ignore"
  else
    : >"$ignore"
  fi

  # gitleaks, never chosen by the checkout: GITLEAKS (absolute), else the first base's mise.toml pin through mise in a
  # temp folder that holds only that pin (MISE_CEILING_PATHS: no parent folder's config; env -i: no MISE_* variable).
  local gitleaks gitleaks_from repo_real common_real
  real_path() { readlink -f -- "$1" 2>/dev/null || realpath -- "$1" 2>/dev/null; }
  repo_real="$(cd "$repo" && pwd -P)" || untrusted "cannot resolve $repo"
  common_real="$(cd "$common" && pwd -P)" || untrusted "cannot resolve $common"
  in_checkout() {
    local given="$1" resolved root
    resolved="$(real_path "$given")" && [ -n "$resolved" ] || return 0
    for root in "$repo" "$repo_real" "$common" "$common_real"; do
      case "$given/" in "$root"/*) return 0 ;; esac
      case "$resolved/" in "$root"/*) return 0 ;; esac
    done
    return 1
  }
  if [ -n "${GITLEAKS:-}" ]; then
    case "$GITLEAKS" in
    /*) gitleaks="$GITLEAKS" gitleaks_from="GITLEAKS" ;;
    *) untrusted "GITLEAKS must be an absolute path (got '$GITLEAKS'): a bare name or a relative path is resolved by PATH or the folder" ;;
    esac
  else
    local pin mise_bin mise_env where
    sgit cat-file -e "${bases[0]}:mise.toml" 2>/dev/null ||
      untrusted "gitleaks not found: GITLEAKS is unset and the base ${bases[0]} has no mise.toml to pin it (pass GITLEAKS=<absolute path>)"
    checked sgit cat-file blob "${bases[0]}:mise.toml" >"$work/base-mise.toml"
    pin="$(sed -n 's/^[[:space:]]*gitleaks[[:space:]]*=[[:space:]]*"\([^"]*\)".*/\1/p' "$work/base-mise.toml" | head -n 1)"
    [[ "$pin" =~ ^[0-9][0-9A-Za-z.+_-]*$ ]] ||
      untrusted "gitleaks not found: GITLEAKS is unset and the base's mise.toml pins no plain gitleaks version (got '${pin}')"
    mise_bin="$(command -v mise 2>/dev/null)" ||
      untrusted "gitleaks not found: GITLEAKS is unset and mise is not on PATH (mise install; or GITLEAKS=<absolute path>)"
    case "$mise_bin" in /*) ;; *) untrusted "mise resolves to '$mise_bin', not an absolute path" ;; esac
    in_checkout "$mise_bin" && untrusted "mise at $mise_bin is inside the checkout or its git folder: refused"
    mkdir -p "$work/mise/pin" || exit 1
    printf '[tools]\ngitleaks = "%s"\n' "$pin" >"$work/mise/pin/mise.toml" || exit 1
    mise_env=(env -i PATH="$PATH" HOME="${HOME:-$work/home}" MISE_CEILING_PATHS="$work/mise")
    [ -z "${MISE_DATA_DIR:-}" ] || mise_env+=(MISE_DATA_DIR="$MISE_DATA_DIR")
    [ -z "${XDG_DATA_HOME:-}" ] || mise_env+=(XDG_DATA_HOME="$XDG_DATA_HOME")
    gitleaks="$(cd "$work/mise/pin" && "${mise_env[@]}" "$mise_bin" which gitleaks 2>"$work/mise.err" | tail -n 1)"
    if [ -z "$gitleaks" ]; then
      where="$(cd "$work/mise/pin" && "${mise_env[@]}" "$mise_bin" where gitleaks 2>>"$work/mise.err" | tail -n 1)"
      [ -z "$where" ] || gitleaks="$where/gitleaks"
    fi
    [ -n "$gitleaks" ] || {
      grep -v WARN "$work/mise.err" | head -n 4 | sed 's/^/    /' >&2
      untrusted "gitleaks not found: mise names no gitleaks for the base's pin $pin (mise install gitleaks@$pin; or GITLEAKS=<absolute path>)"
    }
    case "$gitleaks" in /*) ;; *) untrusted "mise named '$gitleaks' for gitleaks, not an absolute path" ;; esac
    gitleaks_from="the base's mise.toml pin ($pin), outside the checkout"
  fi
  [ -f "$gitleaks" ] && [ -x "$gitleaks" ] || untrusted "gitleaks not found: $gitleaks is not an executable file (from ${gitleaks_from})"
  in_checkout "$gitleaks" &&
    untrusted "gitleaks at $gitleaks is inside the checkout or its git folder ($repo_real, $common_real): refused, a train could have written it"
  [ "$(basename "$(real_path "$gitleaks")")" != mise ] ||
    untrusted "gitleaks at $gitleaks is mise (a shim): it would pick the binary by the folder it runs in; pass the installed binary"
  (cd "$work/empty" && isolated "$scratch" "$gitleaks" version >/dev/null 2>&1) ||
    untrusted "gitleaks does not run: $gitleaks (from ${gitleaks_from})"
  echo "secret scan: gitleaks $gitleaks (from ${gitleaks_from})"

  local log_opts="--text --no-color --no-textconv --no-ext-diff --diff-merges=first-parent"
  local commits expected scanned failed=0
  commits="$(checked sgit rev-list --count "$tip" --not "${bases[@]}")" || exit 3
  echo "secret scan, history: ${commits} commit(s) of HEAD on none of ${bases[*]} (rules from ${bases[0]})"
  # The commits gitleaks counts: those whose first-parent patch has a hunk in a file it does not delete.
  # shellcheck disable=SC2086 # log_opts: flags only, split on purpose
  checked sgit log -p $log_opts --format='tformat:commit %H' "$tip" --not "${bases[@]}" >"$work/history.patch"
  expected="$(awk '/^commit [0-9a-f]+$/ { c = $2; del = 0; next }
    /^diff --git / { del = 0; next }
    /^deleted file mode / { del = 1; next }
    /^@@ / { if (!del && c != "" && !(c in seen)) { seen[c] = 1; n++ } }
    END { print n + 0 }' "$work/history.patch")"
  (cd "$work/empty" && isolated "$scratch" "$gitleaks" git --config "$config" --gitleaks-ignore-path "$ignore" \
    --ignore-gitleaks-allow --redact -v --no-banner --no-color \
    --log-opts="$log_opts $tip --not ${bases[*]}" "$work/empty") >"$work/history.log" 2>&1 || failed=1
  cat "$work/history.log"
  logged_error "$work/history.log" && untrusted "gitleaks logged an error on the history"
  grep -q 'leaks found:' "$work/history.log" && failed=1
  scanned="$(sed -n 's/.*[^0-9]\([0-9][0-9]*\) commits scanned.*/\1/p' "$work/history.log" | tail -n 1)"
  [ "$scanned" = "$expected" ] ||
    untrusted "gitleaks scanned ${scanned:-no} commit(s) of the history, git log -p has ${expected} with a hunk"

  # Each commit object as stored: the message whatever its encoding header says, the extra headers, the author /
  # committer names. One gitleaks stdin per commit, so a finding names its sha (and the rule ids, never a value).
  local sha rules rc objects=0
  checked sgit rev-list "$tip" --not "${bases[@]}" >"$work/commits"
  while read -r sha; do
    checked sgit cat-file commit "$sha" >"$work/obj"
    { tr '\000' '\n' <"$work/obj" && printf '\n' && tr -d '\000' <"$work/obj"; } >"$work/obj.txt" || exit 1
    rm -f "$work/obj.json"
    (cd "$work/empty" && isolated "$scratch" "$gitleaks" stdin --config "$config" --gitleaks-ignore-path "$ignore" \
      --ignore-gitleaks-allow --redact --no-banner --no-color --report-format json --report-path "$work/obj.json") \
      <"$work/obj.txt" >"$work/obj.log" 2>&1
    rc=$?
    logged_error "$work/obj.log" && untrusted "gitleaks logged an error on the commit object of $sha"
    rules="$([ -f "$work/obj.json" ] && grep -o '"RuleID": *"[^"]*"' "$work/obj.json" | sed 's/.*"\([^"]*\)"$/\1/' | sort -u | tr '\n' ' ' | sed 's/ $//')"
    if [ -n "$rules" ]; then
      echo "FINDING  $sha  rules: $rules (the commit object: message, headers, author / committer)"
      failed=1
    elif grep -q 'leaks found:' "$work/obj.log"; then
      echo "FINDING  $sha  gitleaks says leaks found with no report (the commit object)"
      failed=1
    elif [ "$rc" -ne 0 ]; then
      untrusted "gitleaks exit $rc on the commit object of $sha with no finding"
    fi
    objects=$((objects + 1))
  done <"$work/commits"
  [ "$objects" = "$commits" ] || untrusted "read ${objects} commit object(s), the history has ${commits}"
  echo "secret scan, commit objects: ${objects} commit(s) (message as stored, headers, author / committer)"

  # The tree HEAD tracks, written out through a throw-away index in the scratch folder: no smudge filter, no eol or
  # working-tree-encoding conversion and no export-ignore can change or leave out a file (GIT_ATTR_SOURCE = the empty
  # tree: the train's .gitattributes is not read; no config, so no filter). The checkout's own index is untouched.
  # Scanned with paths relative to the repository root, so the path entries of .gitleaks.toml apply as written.
  local tree_env=(env GIT_INDEX_FILE="$work/index" GIT_WORK_TREE="$work/tree"
    GIT_ATTR_SOURCE=4b825dc642cb6eb9a060e54bf8d69288fbee4904)
  checked isolated "$scratch" "${tree_env[@]}" git read-tree "$tip"
  checked isolated "$scratch" "${tree_env[@]}" git checkout-index --all
  # The train's .gitleaksignore would be read as fingerprints (gitleaks dir loads <source>/.gitleaksignore): renamed,
  # so its text is scanned like any file but cannot hide a finding.
  if [ -e "$work/tree/.gitleaksignore" ]; then mv "$work/tree/.gitleaksignore" "$work/tree/.gitleaksignore.tip" || exit 1; fi
  local files bytes
  files="$(find "$work/tree" -type f | wc -l | tr -d ' ')"
  bytes="$(find "$work/tree" -type f -exec cat {} + | wc -c | tr -d ' ')"
  echo "secret scan, tree: the ${files} file(s) HEAD tracks"
  (cd "$work/tree" && isolated "$scratch" "$gitleaks" dir . --config "$config" --gitleaks-ignore-path "$ignore" \
    --ignore-gitleaks-allow --redact -v --no-banner --no-color) >"$work/tree.log" 2>&1 || failed=1
  cat "$work/tree.log"
  logged_error "$work/tree.log" && untrusted "gitleaks logged an error on the tree"
  grep -q 'leaks found:' "$work/tree.log" && failed=1
  # gitleaks skips allowlisted paths (lock files, images, .gitleaks.toml paths entries) before it counts their bytes,
  # so its count is at most the tree's; a tree with bytes in it and none scanned is a broken scan.
  scanned="$(sed -n 's/.* scanned ~\([0-9][0-9]*\) bytes.*/\1/p' "$work/tree.log" | tail -n 1)"
  if [ -z "$scanned" ] || [ "$scanned" -gt "$bytes" ] || { [ "$bytes" -gt 0 ] && [ "$scanned" -eq 0 ]; }; then
    untrusted "gitleaks scanned ${scanned:-no} byte(s) of the tree, whose ${files} file(s) hold ${bytes}"
  fi
  return "$failed"
}

all_scope() {
  local config="${SECRET_SCAN_CONFIG:-$repo/.gitleaks.toml}" gitleaks="${GITLEAKS:-gitleaks}"
  command -v "$gitleaks" >/dev/null 2>&1 || {
    echo "secret-scan: gitleaks not found (mise install, or GITLEAKS=<path>)" >&2
    exit 1
  }
  [ -f "$config" ] || {
    echo "secret-scan: no gitleaks config at $config" >&2
    exit 2
  }
  if [ "$(git rev-parse --is-shallow-repository)" = "true" ]; then
    echo "::warning::secret-scan: a shallow clone; only the fetched history is scanned (CI fetches it all)"
  fi
  echo "secret scan, every ref: $(git for-each-ref refs/heads refs/remotes refs/tags | wc -l | tr -d ' ') ref(s)"
  "$gitleaks" git --config "$config" --ignore-gitleaks-allow --redact -v --no-banner --log-opts="--all" \
    ${SECRETS_REPORT:+--report-format json --report-path "$SECRETS_REPORT"} .
}

if [ "$mode" = all ]; then all_scope; else train_scope; fi
