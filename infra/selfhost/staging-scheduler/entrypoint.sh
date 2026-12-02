#!/bin/sh
# Starts the self-hosted staging cron scheduler (ACA-3137, CRONS.md "How the crons run").
# The gateway key arrives as CRON_GATEWAY_KEY from the host-only .env. It is written once into a curl
# config on the container's tmpfs (mode 600) and dropped from the environment before supercronic starts,
# so no job sees it in its environment or on a command line, and nothing logs it.
set -eu
: "${CRON_GATEWAY_KEY:?CRON_GATEWAY_KEY is not set (host .env, RUNBOOK.md Provision)}"
case "$CRON_GATEWAY_KEY" in
  *[!A-Za-z0-9_-]*)
    echo "scheduler: CRON_GATEWAY_KEY must be letters, digits, - or _ (openssl rand -hex 32)" >&2
    exit 2
    ;;
esac
umask 077
mkdir -p /tmp/cron
printf 'header = "X-Academorix-Cron-Key: %s"\n' "$CRON_GATEWAY_KEY" >/tmp/cron/gateway.curlrc
unset CRON_GATEWAY_KEY
# -passthrough-logs: a job's stderr (curl's one-line error, never a response body) reaches the log.
exec /usr/local/bin/supercronic -passthrough-logs /etc/academorix/crontab
