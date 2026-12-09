#!/usr/bin/env bash
# Academorix file contract:
# Purpose: brings up the self-hosted staging compose stack (ACA-3137 part A) with every value read BY NAME from SSM, as production-selfhost's academorix-up does: (1) every Encore secret, one SecureString per name under /academorix/selfhost/staging/secrets/, into SECRET_JSON (get-parameters-by-path, decrypted; the infra config reads {"$env": "SECRET_JSON"}), the tunnel token left out, and every DECLARED secret (src/generated/encore-resources.json) that SSM does not hold set to "" there, exactly an empty Encore secret (provider off: SSM cannot store an empty value); (2) the cron gateway key for the scheduler (its CronGatewayKey entry); (3) the Cloudflare Tunnel token (secrets/CloudflareTunnelToken, token mode) for cloudflared's --token-file, unset = tunnel off; (4) the optional Sentry DSN (/academorix/selfhost/staging/sentry-dsn) into .env, unset = Sentry off; (5) the Better Stack logs source token (/academorix/selfhost/staging/betterstack/logs-token) for the Vector shipper's tmpfs secret file, with its ingest URL (betterstack/logs-endpoint, no token in it) into .env, unset = shipping off.
# Boundary: SSM reads only (no AWS write). Secret values go only into files on tmpfs (SELFHOST_RUN_DIR, default /dev/shm/academorix-selfhost, mode 700; refused when not tmpfs): app-secrets.env (SECRET_JSON, the app's only), scheduler.env (CRON_GATEWAY_KEY, the scheduler's only), tunnel/token and logs/token (0400). Never .env, app.env, a command line, a log or this repository; an app.env holding a SECRET_ line is refused.
# Runtime: bash on the staging host (docker compose plugin, AWS CLI v2, jq)
# Governing contract: infra/selfhost/RUNBOOK.md
#
# Usage, from infra/selfhost/ on the host:
#   ./up.sh                      # refresh every value, then `docker compose up -d`
#   ./up.sh app scheduler        # refresh, then `docker compose up -d app scheduler`
#   ./up.sh --build scheduler    # every argument passes through to `docker compose up -d`
#   ./up.sh --key-only           # refresh the tmpfs files and .env only (before `docker compose run --rm …`;
#                                # after a reboot every compose command needs this first: tmpfs is empty)
#
# SSM region: SSM_REGION in .env (compose.env.example; default me-central-1; the environment's
# SELFHOST_SSM_REGION overrides it for one run). GCC only: me-central-1, with one exception for
# this staging stack (TEST DATA ONLY; CTO ruling, 3 Dec): eu-north-1, where the staging box lives, accepted
# only with INTERIM_EU=1 in .env and announced with a warning. INTERIM_EU with a GCC region, and every other
# region, is refused before any AWS call; so is every region of the unsigned-region gate
# (unsigned-regions.txt: eu-west-3, me-south-1; ACA-3982 waves r6, r7), named here because the staging
# host may hold only part of this folder (a test keeps the two lists equal). .env is read line by line
# for these two names, never sourced.
# Secrets from a host file instead of SSM (ACA-4070, owner 9 Dec 2026: production on Hetzner Helsinki,
# where there is no AWS principal): SECRETS_SOURCE=file in .env reads every value BY NAME from one JSON
# object in SECRETS_FILE (default /etc/academorix/secrets.json; it must be a regular file of this user or
# root, mode 600 or 400, never in this repository). Its keys are the Encore secret names plus
# CloudflareTunnelToken, SentryDsn, BetterstackLogsToken and BetterstackLogsEndpoint. The SSM region gate
# does not apply to it (no SSM call is made). Values are made on the host by hetzner/secrets-init.sh
# (generated keys) and hetzner/secret-set.sh (a value the owner types), never shown.
# Env (names only): SELFHOST_SSM_REGION, SECRETS_PATH, SENTRY_DSN_PARAM,
# TUNNEL_TOKEN_PARAM, BETTERSTACK_LOGS_TOKEN_PARAM and BETTERSTACK_LOGS_ENDPOINT_PARAM (defaults: the names
# above), SELFHOST_RUN_DIR, SELFHOST_SECRET_NAMES (default src/generated/encore-resources.json: the declared
# secret names) and the host's read-only AWS principal (RUNBOOK.md "Provision").
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
cd "$here"

secrets_path=${SECRETS_PATH:-/academorix/selfhost/staging/secrets}
sentry_param=${SENTRY_DSN_PARAM:-/academorix/selfhost/staging/sentry-dsn}
tunnel_param=${TUNNEL_TOKEN_PARAM:-/academorix/selfhost/staging/secrets/CloudflareTunnelToken}
logs_param=${BETTERSTACK_LOGS_TOKEN_PARAM:-/academorix/selfhost/staging/betterstack/logs-token}
logs_endpoint_param=${BETTERSTACK_LOGS_ENDPOINT_PARAM:-/academorix/selfhost/staging/betterstack/logs-endpoint}
run_dir=${SELFHOST_RUN_DIR:-/dev/shm/academorix-selfhost}
names_file=${SELFHOST_SECRET_NAMES:-src/generated/encore-resources.json}
env_file=.env

if [ ! -f "$env_file" ]; then
  echo "up: $here/$env_file is missing (RUNBOOK.md Provision)" >&2
  exit 1
fi

# The SSM region and the interim flag, from .env by NAME (the last line wins; an optional `export `, a
# trailing ` # comment` and one pair of quotes are dropped; whatever is left must pass the check below).
# Never `source .env`: it holds passwords, and a sourced line could run a command.
env_line() {
  local v
  v=$(sed -n -E "s/^[[:space:]]*(export[[:space:]]+)?$1=(.*)\$/\2/p" "$env_file" | tail -n 1)
  v=${v%%[[:space:]]#*}
  v=${v%"${v##*[![:space:]]}"}
  case "$v" in \"*\" | \'*\') v=${v:1:${#v}-2} ;; esac
  printf '%s' "$v"
}
source_mode=$(env_line SECRETS_SOURCE)
secrets_file=$(env_line SECRETS_FILE)
secrets_file=${secrets_file:-/etc/academorix/secrets.json}
region=${SELFHOST_SSM_REGION:-$(env_line SSM_REGION)}
region=${region:-me-central-1}
interim_eu=$(env_line INTERIM_EU)
[ "$interim_eu" != 0 ] || interim_eu=""
if [ "$source_mode" = file ]; then
  [ -f "$secrets_file" ] && [ ! -L "$secrets_file" ] || { echo "up: SECRETS_FILE $secrets_file is missing (hetzner/secrets-init.sh)" >&2; exit 1; }
  case "$(stat -c %a -- "$secrets_file")" in 600 | 400) ;; *) echo "up: $secrets_file must be mode 600 or 400" >&2; exit 1 ;; esac
  case "$(stat -c %u -- "$secrets_file")" in 0 | "$(id -u)") ;; *) echo "up: $secrets_file must belong to root or this user" >&2; exit 1 ;; esac
  region="file"
fi
# One value by NAME: from the host file, or from SSM (the parameter path).
param() { # $1 = SSM parameter path, $2 = the file key, $3 = --with-decryption or empty
  if [ "$source_mode" = file ]; then
    jq -r --arg k "$2" '.[$k] // empty' "$secrets_file" 2>/dev/null
  else
    aws ssm get-parameter --region "$region" --name "$1" ${3:-} --query Parameter.Value --output text 2>/dev/null
  fi
}
[ "$source_mode" = file ] || case "$region:$interim_eu" in
  eu-west-3:* | me-south-1:*)
    echo "up: SSM region $region is refused: it needs a new owner signature before any use (runway.yaml regions.data does not list it; ACA-3982)" >&2
    exit 1
    ;;
  me-central-1:) ;;
  me-central-1:*)
    echo "up: INTERIM_EU in .env is only for the interim staging region eu-north-1; SSM region $region is a GCC region (remove INTERIM_EU from .env)" >&2
    exit 1
    ;;
  eu-north-1:1)
    echo "up: WARNING: SSM region eu-north-1 (interim, staging TEST DATA ONLY): these secrets are read from OUTSIDE THE GCC (RUNBOOK.md Provision 4)" >&2
    ;;
  eu-north-1:*)
    echo "up: SSM region eu-north-1 is not a GCC region (me-central-1); staging may read it only with INTERIM_EU=1 in .env" >&2
    exit 1
    ;;
  *)
    echo "up: SSM region '$region' is not a GCC region (me-central-1; staging also eu-north-1 with INTERIM_EU=1)" >&2
    exit 1
    ;;
esac
command -v jq >/dev/null || { echo "up: jq is required (RUNBOOK.md Provision 1)" >&2; exit 1; }
# app.env is for non-secret config only: every Encore secret comes from SSM into SECRET_JSON.
if [ -f app.env ] && grep -q -E '^[[:space:]]*(export[[:space:]]+)?SECRET_[A-Za-z0-9_]*=' app.env; then
  echo "up: app.env holds SECRET_ lines; Encore secrets come from SSM ($secrets_path/<Name>) only: remove them" >&2
  exit 1
fi
# The secret names the backend declares (names only, never a value). A declared secret missing from
# SECRET_JSON is "not set" to the Encore runtime (a direct read throws), so each one SSM does not hold is
# given "" below: an empty Encore secret, which every reader (readAppSecret) takes as unset = provider off.
declared=$(jq -c '[.secrets[] | if type == "string" then . else .name end] | unique' "$names_file" 2>/dev/null) ||
  declared=""
if [ -z "$declared" ] || [ "$declared" = "[]" ]; then
  echo "up: cannot read the declared secret names from $names_file (run node scripts/encore-resources.mjs)" >&2
  exit 1
fi

# Every Encore secret, by path: name = the parameter's last segment. The values live in shell variables
# and pipes only (never an argument of another process, never echoed). The tunnel token sits under the
# same path but is not an Encore secret: it is left out here and handled below.
if [ "$source_mode" = file ]; then
  sj=$(jq -c 'with_entries(select(.key | test("^(CloudflareTunnelToken|SentryDsn|BetterstackLogsToken|BetterstackLogsEndpoint)$") | not) | select(.value | type == "string"))' "$secrets_file" 2>/dev/null) || sj=""
else
sj=$(aws ssm get-parameters-by-path --region "$region" --path "$secrets_path" --with-decryption \
  --recursive --output json 2>/dev/null |
  jq -c --arg skip "${tunnel_param##*/}" \
    '[.Parameters[] | {key: (.Name | split("/") | last), value: .Value} | select(.key != $skip)] | from_entries') ||
  sj=""
fi
if [ -z "$sj" ] || [ "$sj" = "{}" ]; then
  echo "up: no Encore secret readable under $secrets_path in $region (unset, or the host's principal lacks ssm:GetParametersByPath / kms:Decrypt on it)" >&2
  exit 1
fi
count=$(printf '%s' "$sj" | jq 'length')
# Absent = off: a declared name SSM does not hold becomes "" (what an empty Encore secret reads as; the
# provider refuses with not configured). The values stay in the pipe; only names go on jq's command line.
absent=$(printf '%s' "$sj" | jq -r --argjson d "$declared" \
  '. as $s | [$d[] | select(. as $n | $s | has($n) | not)] | "\(length) \(join(" "))"')
sj=$(printf '%s' "$sj" | jq -c --argjson d "$declared" '($d | map({key: ., value: ""}) | from_entries) + .')
if [ "${absent%% *}" != "0" ]; then
  echo "up: ${absent%% *} declared secret(s) absent under $secrets_path, set to \"\" (off): ${absent#* }"
fi

# The cron gateway key: the scheduler's header and the app's CronGatewayKey, one value.
key=$(printf '%s' "$sj" | jq -r '.CronGatewayKey // empty')
if [ -z "$key" ]; then
  echo "up: cannot read $secrets_path/CronGatewayKey in $region" >&2
  exit 1
fi
case "$key" in
  *[!A-Za-z0-9_-]*)
    echo "up: $secrets_path/CronGatewayKey must be letters, digits, - or _ (openssl rand -hex 32)" >&2
    exit 1
    ;;
esac
if [ "${#key}" -lt 32 ]; then
  echo "up: $secrets_path/CronGatewayKey must be at least 32 characters (openssl rand -hex 32)" >&2
  exit 1
fi

# Sentry (optional, by NAME): the owner places the DSN. Unset or unreadable = Sentry off (SENTRY_DSN empty),
# never a stop. A value with characters a DSN never has is left out too (it would break the .env line).
dsn=$(param "$sentry_param" SentryDsn --with-decryption) || dsn=""
if [ "$dsn" = "None" ]; then dsn=""; fi
case "$dsn" in
  *[!A-Za-z0-9:/@._-]*) dsn="" ;;
esac

umask 077
# Secret files live in memory only: a tmpfs folder of this user, mode 700 (RUNBOOK.md "Provision").
case "$run_dir" in /*) ;; *) echo "up: SELFHOST_RUN_DIR must be an absolute path" >&2; exit 1 ;; esac
mkdir -p -- "$run_dir/tunnel" "$run_dir/logs"
chmod 700 -- "$run_dir" "$run_dir/tunnel" "$run_dir/logs"
if [ "$(stat -f -c %T -- "$run_dir")" != "tmpfs" ]; then
  echo "up: $run_dir is not on tmpfs (set SELFHOST_RUN_DIR to a tmpfs folder)" >&2
  exit 1
fi

# Cloudflare Tunnel token (token mode, by NAME): into a 0400 file for cloudflared's --token-file only.
# Unset or unreadable = tunnel off (the file is removed; the `tunnel` profile stays off).
tt=$(param "$tunnel_param" CloudflareTunnelToken --with-decryption) || tt=""
if [ "$tt" = "None" ]; then tt=""; fi
profiles=""
if [ -n "$tt" ]; then
  rm -f -- "${run_dir:?}/tunnel/token.new"
  (umask 377 && printf '%s' "$tt" >"$run_dir/tunnel/token.new")
  mv -f -- "$run_dir/tunnel/token.new" "$run_dir/tunnel/token"
  profiles="tunnel"
  echo "up: tunnel token refreshed in $run_dir/tunnel from $tunnel_param"
else
  rm -f -- "${run_dir:?}/tunnel/token"
  echo "up: tunnel off ($tunnel_param unset)"
fi
unset tt

# Logs to Better Stack (by NAME): the source token into a 0400 tmpfs file the Vector shipper reads as
# SECRET[betterstack.token]; the ingest URL (no token in it) into .env. Both set = the `logs` profile on;
# otherwise shipping is off (the token file is removed) and the stack still starts.
lt=$(param "$logs_param" BetterstackLogsToken --with-decryption) || lt=""
le=$(param "$logs_endpoint_param" BetterstackLogsEndpoint) || le=""
if [ "$lt" = "None" ]; then lt=""; fi
case "$le" in
  https://*) case "${le#https://}" in "" | *[!A-Za-z0-9./_-]*) le="" ;; esac ;;
  *) le="" ;;
esac
if [ -n "$lt" ] && [ -n "$le" ]; then
  rm -f -- "${run_dir:?}/logs/token.new"
  (umask 377 && printf '%s' "$lt" >"$run_dir/logs/token.new")
  mv -f -- "$run_dir/logs/token.new" "$run_dir/logs/token"
  profiles="${profiles:+$profiles,}logs"
  echo "up: logs to Better Stack on ($logs_param, $logs_endpoint_param)"
else
  rm -f -- "${run_dir:?}/logs/token"
  le=""
  echo "up: logs to Better Stack off ($logs_param or $logs_endpoint_param unset)"
fi
unset lt

# The app's SECRET_JSON and the scheduler's key: one tmpfs env file each (compose env_file, format raw:
# no quoting or ${} in a value is interpreted), so neither container sees the other's value.
(umask 077 && printf 'SECRET_JSON=%s\n' "$sj" >"$run_dir/app-secrets.env.new")
mv -f -- "$run_dir/app-secrets.env.new" "$run_dir/app-secrets.env"
(umask 077 && printf 'CRON_GATEWAY_KEY=%s\n' "$key" >"$run_dir/scheduler.env.new")
mv -f -- "$run_dir/scheduler.env.new" "$run_dir/scheduler.env"
unset sj key
echo "up: SECRET_JSON refreshed in $run_dir/app-secrets.env ($count names from $secrets_path, $region)"

tmp=$(mktemp "$here/.env.XXXXXX")
trap 'rm -f -- "${tmp:?}"' EXIT
# CRON_GATEWAY_KEY never stays in .env (an older bring-up wrote it there).
grep -v -e '^CRON_GATEWAY_KEY=' -e '^SENTRY_DSN=' -e '^SELFHOST_UID=' -e '^SELFHOST_RUN_DIR=' \
  -e '^DOCKER_GID=' -e '^BETTERSTACK_LOGS_ENDPOINT=' "$env_file" >"$tmp" || true
printf 'SENTRY_DSN=%s\n' "$dsn" >>"$tmp"
# Not secret: the uid that owns the token files (the token-reading containers run as it), their folder,
# the Docker socket's group (the log shipper reads container logs through it) and the logs ingest URL.
printf 'SELFHOST_UID=%s\nSELFHOST_RUN_DIR=%s\n' "$(id -u)" "$run_dir" >>"$tmp"
printf 'DOCKER_GID=%s\nBETTERSTACK_LOGS_ENDPOINT=%s\n' "$(stat -c %g /var/run/docker.sock 2>/dev/null || echo 0)" "$le" >>"$tmp"
mv -- "$tmp" "$env_file"
trap - EXIT
if [ -n "$dsn" ]; then echo "up: SENTRY_DSN refreshed from $sentry_param"; else echo "up: Sentry off ($sentry_param unset)"; fi
unset dsn

if [ "${1:-}" = "--key-only" ]; then
  exit 0
fi
if [ -n "$profiles" ]; then export COMPOSE_PROFILES="${COMPOSE_PROFILES:+$COMPOSE_PROFILES,}$profiles"; fi
exec docker compose up -d "$@"
