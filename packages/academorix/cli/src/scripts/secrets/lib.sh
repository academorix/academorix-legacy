# Shared by the sync scripts in this folder (source it; it is not run on its own).
#
# Every Infisical call names its project with --projectId: a worktree or a release copy has no
# .infisical.yaml / .infisical.json (they are untracked and live only in the main checkout), and
# without the id every read fails and used to look like "missing" (sync-to-eas.sh, 25 Nov).

# Sets INFISICAL_PROJECT_ID from the environment, this checkout's or the main checkout's Infisical
# file (found through git's common dir). Fails with a message when none has it.
infisical_project_id() {
  [[ -n "${INFISICAL_PROJECT_ID:-}" ]] && return 0
  local top common f
  top="$(git rev-parse --show-toplevel 2>/dev/null || true)"
  common="$(git rev-parse --git-common-dir 2>/dev/null || true)"
  [[ -n "$common" ]] && common="$(cd "$common/.." && pwd)"
  for f in "$top/.infisical.yaml" "$top/.infisical.json" "$common/.infisical.yaml" "$common/.infisical.json"; do
    [[ -f "$f" ]] || continue
    # The project id only: `project-id: …` / `workspaceId: …` (YAML) or "workspaceId": "…" (JSON).
    INFISICAL_PROJECT_ID="$(sed -nE 's/^[[:space:]]*"?(project-id|projectId|workspaceId)"?:[[:space:]]*"?([A-Za-z0-9-]+)"?.*/\2/p' "$f" | head -1)"
    [[ -n "$INFISICAL_PROJECT_ID" ]] && break
  done
  if [[ -z "${INFISICAL_PROJECT_ID:-}" ]]; then
    echo "no Infisical project id: set INFISICAL_PROJECT_ID or run from a checkout with .infisical.yaml" >&2
    return 1
  fi
  export INFISICAL_PROJECT_ID
}

# write_stdin VAR CMD…: runs CMD with the value of the variable VAR on its stdin (printf is a builtin, so the
# value is on no command line; no newline is added) and stdout dropped. Runs in this shell (not a pipeline),
# so on failure it returns the code and leaves one line of CMD's error text (colour codes removed, at most
# 200 characters) in $run_error: a CLI's error text never holds what came on its stdin.
write_stdin() {
  local _err _rc=0 _var="$1"
  shift
  _err="$(mktemp)"
  "$@" < <(printf '%s' "${!_var}") >/dev/null 2>"$_err" || _rc=$?
  run_error="$(tr '\n' ' ' <"$_err" | sed -E 's/\x1b\[[0-9;]*m//g' | cut -c1-200)"
  rm -f "$_err"
  return "$_rc"
}

# is_optional NAME: true when NAME is one of $OPTIONAL_NAMES (space-separated, set by sync.sh from the manifest's
# optional rows). An optional name may be empty in Infisical; the destination is then left as it is.
is_optional() {
  [[ " ${OPTIONAL_NAMES:-} " == *" $1 "* ]]
}

# infisical_read VAR NAME ENV PATH: puts the value into the variable VAR (never on stdout, never
# printed). On failure, returns 1 and leaves the CLI's error text (which never holds a value) in
# $infisical_error, one line, at most 200 characters, for the caller to print instead of "missing".
infisical_read() {
  local _err _val _rc=0
  _err="$(mktemp)"
  _val="$(infisical secrets get "$2" --projectId="$INFISICAL_PROJECT_ID" --env="$3" --path="$4" \
    --plain --silent 2>"$_err")" || _rc=$?
  infisical_error="$(tr '\n' ' ' <"$_err" | sed -E 's/\x1b\[[0-9;]*m//g' | cut -c1-200)"
  rm -f "$_err"
  printf -v "$1" '%s' "$_val"
  unset _val
  return "$_rc"
}
