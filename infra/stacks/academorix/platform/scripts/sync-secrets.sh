#!/usr/bin/env bash
# Copy the owner-filled infra secrets from Infisical into AWS Secrets Manager (runbook §4).
#
# A HUMAN runs this, with AWS credentials allowed secretsmanager:PutSecretValue on academorix/*.
# Values flow Infisical → stdin of `aws secretsmanager put-secret-value`; they are never printed,
# written to a file or put on a command line. Infisical is the source of truth: change a value
# there, run this again, then run the infra-platform workflow with `restart` ticked.
#
#   bash infra/stacks/academorix/platform/scripts/sync-secrets.sh            # every entry whose Infisical value exists
#   bash infra/stacks/academorix/platform/scripts/sync-secrets.sh OPS_SMTP_PASSWORD STATUS_SLACK_WEBHOOK_URL
#
# Infisical: environment `prod`, path /infra (override with INFISICAL_ENV / INFISICAL_PATH).
set -euo pipefail
INFISICAL_ENV="${INFISICAL_ENV:-prod}"
INFISICAL_PATH="${INFISICAL_PATH:-/infra}"
command -v infisical >/dev/null || { echo "infisical CLI not found" >&2; exit 1; }
command -v aws >/dev/null || { echo "aws CLI not found" >&2; exit 1; }
# Every Infisical call names the project (a worktree has no .infisical.yaml of its own).
# shellcheck source=packages/academorix/cli/src/scripts/secrets/lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../../.." && pwd)/packages/academorix/cli/src/scripts/secrets/lib.sh"  # no git needed (a release copy)
infisical_project_id

# Infisical name | AWS region | Secrets Manager name
# (DOCKERHUB_PULL_CREDENTIALS is JSON: {"username":"…","accessToken":"…"}, a read-only Docker Hub token.)
MAP="
OPS_TUNNEL_TOKEN|me-central-1|academorix/ops/production/cloudflare-tunnel-token
OPS_SMTP_PASSWORD|me-central-1|academorix/ops/production/smtp-password
OPS_STAGING_TUNNEL_TOKEN|me-central-1|academorix/ops/staging/cloudflare-tunnel-token
OPS_STAGING_SMTP_PASSWORD|me-central-1|academorix/ops/staging/smtp-password
STATUS_TUNNEL_TOKEN|eu-west-1|academorix/status/cloudflare-tunnel-token
STATUS_SMTP_PASSWORD|eu-west-1|academorix/status/smtp-password
STATUS_SLACK_WEBHOOK_URL|eu-west-1|academorix/status/slack-webhook-url
CI_CACHE_TUNNEL_TOKEN|me-central-1|academorix/ci-cache/cloudflare-tunnel-token
BETTERSTACK_CLOUDWATCH_URL|me-central-1|academorix/alerts/betterstack-cloudwatch-url
DOCKERHUB_PULL_CREDENTIALS|me-central-1|ecr-pullthroughcache/docker-hub
"
only=" $* "
while IFS='|' read -r name region id; do
  [ -z "$name" ] && continue
  [ -n "${*:-}" ] && [[ "$only" != *" $name "* ]] && continue
  if ! infisical_read value "$name" "$INFISICAL_ENV" "$INFISICAL_PATH"; then
    echo "skip  $name (Infisical $INFISICAL_ENV:$INFISICAL_PATH: $infisical_error)"
    continue
  fi
  if [[ -z "$value" ]]; then
    echo "skip  $name (empty in Infisical $INFISICAL_ENV:$INFISICAL_PATH)"
    continue
  fi
  printf '%s' "$value" | tr -d '\n' \
    | aws secretsmanager put-secret-value --region "$region" --secret-id "$id" \
      --secret-string file:///dev/stdin >/dev/null
  unset value
  echo "set   $id ($region) from $name"
done <<<"$MAP"
