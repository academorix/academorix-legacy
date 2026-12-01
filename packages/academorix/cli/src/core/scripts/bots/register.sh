#!/bin/sh
# Owner-run: register the Figentra bots and store their credentials in Infisical /agents.
# Agents never run this (apps/academorix/help/src/internal/runbooks/bots.md). Prints only "stored <NAME>" and the next step.
#
#   packages/academorix/cli/src/core/scripts/bots/register.sh github [product…]        create the GitHub Apps (all four by default)
#   packages/academorix/cli/src/core/scripts/bots/register.sh github-install <product> re-fetch the installation id after a late install
#   packages/academorix/cli/src/core/scripts/bots/register.sh linear                   OAuth-install the Linear app (actor=app)
set -eu
here=$(cd "$(dirname "$0")" && pwd)

command -v infisical >/dev/null || { echo "register: install the infisical CLI first" >&2; exit 1; }
if [ -z "${FIGBOT_ROOT:-}" ]; then
  FIGBOT_ROOT=$(cd "$here/../.." && pwd)
  [ -f "$FIGBOT_ROOT/.infisical.json" ] || FIGBOT_ROOT=$(dirname "$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)")
fi
[ -f "$FIGBOT_ROOT/.infisical.json" ] || { echo "register: no .infisical.json in $FIGBOT_ROOT — run: infisical init" >&2; exit 1; }
export FIGBOT_ROOT

if [ "${1:-}" = linear ]; then
  printf 'Linear OAuth app client ID: ' >&2
  read -r FIGBOT_LINEAR_CLIENT_ID
  printf 'Linear OAuth app client secret (hidden): ' >&2
  stty -echo 2>/dev/null || true
  read -r FIGBOT_LINEAR_CLIENT_SECRET
  stty echo 2>/dev/null || true
  echo >&2
  export FIGBOT_LINEAR_CLIENT_ID FIGBOT_LINEAR_CLIENT_SECRET
fi

exec node "$here/register.mjs" "$@"
