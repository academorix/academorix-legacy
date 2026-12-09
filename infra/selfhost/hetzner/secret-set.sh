#!/usr/bin/env bash
# Academorix file contract:
# Purpose: sets ONE secret in the host secrets file (up.sh SECRETS_SOURCE=file; ACA-4070) from a value the
#          owner types, without echo and without it reaching a command line, a log or the shell history.
# Boundary: writes only SECRETS_FILE (default /etc/academorix/secrets.json, mode 600). Prints the name only.
# Usage: sudo infra/selfhost/hetzner/secret-set.sh <Name> [secrets-file]   (then type the value, Enter)
set -euo pipefail
n=${1:?usage: secret-set.sh <Name> [secrets-file]}
case "$n" in *[!A-Za-z0-9]*) echo "secret-set: the name is letters and digits only" >&2; exit 2 ;; esac
f=${2:-${SECRETS_FILE:-/etc/academorix/secrets.json}}
umask 077
mkdir -p -- "$(dirname -- "$f")"
[ -f "$f" ] || printf '{}\n' >"$f"
IFS= read -r -s -p "Value for $n (not shown): " v; echo
[ -n "$v" ] || { echo "secret-set: empty value, nothing changed" >&2; exit 1; }
printf '%s' "$v" | jq -R -s --arg k "$n" --slurpfile cur "$f" '$cur[0] + {($k): .}' >"$f.new"
unset v
chmod 600 -- "$f.new" && mv -f -- "$f.new" "$f"
echo "secret-set: $n saved in $f"
