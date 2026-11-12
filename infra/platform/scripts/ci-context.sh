#!/usr/bin/env bash
# The CDK context for a real diff / deploy, one argument per line (ADR 0044 §10):
#
#   mapfile -t CTX < <(infra/platform/scripts/ci-context.sh)
#   cdk deploy <stacks> "${CTX[@]}"
#
# Everything comes from the account itself with read-only calls (the CI roles allow exactly these):
#   alertEmail            SSM /academorix/infra/alert-email (written once by scripts/bootstrap.sh)
#   githubOidcProviderArn SSM /academorix/infra/github-oidc-provider-arn (only if the provider
#                         existed before this app; bootstrap.sh decides)
#   uploadBuckets.<stage> scripts/discover-encore-buckets.sh
#   *.run / status.slack  scripts/secrets-ready.sh (has the owner filled the secrets?)
# Set OPS_APPS_STAGING=true to start the staging ops apps too (repository variable).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
uae=me-central-1
names() { (cd "$here/.." && node --no-warnings -e "import('./src/config.ts').then((m) => console.log($1))"); }
param() { aws ssm get-parameter --region "$uae" --name "$1" --query Parameter.Value --output text 2>/dev/null || true; }

email="$(param /academorix/infra/alert-email)"
[ -n "$email" ] && [ "$email" != "None" ] || { echo "::error::SSM /academorix/infra/alert-email missing: run scripts/bootstrap.sh" >&2; exit 1; }
echo "-c"; echo "alertEmail=$email"
oidc="$(param /academorix/infra/github-oidc-provider-arn)"
if [ -n "$oidc" ] && [ "$oidc" != "None" ]; then echo "-c"; echo "githubOidcProviderArn=$oidc"; fi

for stage in staging production; do
  buckets="$(AWS_REGION=$uae "$here/discover-encore-buckets.sh" "$stage")"
  echo "-c"; echo "uploadBuckets.$stage=$buckets"
  read -r -a ops_secrets <<<"$(names "m.ownerFilledSecrets('$stage').opsApps.join(' ')")"
  ops_ready="$("$here/secrets-ready.sh" "$uae" "${ops_secrets[@]}")"
  if [ "$stage" = staging ] && [ "${OPS_APPS_STAGING:-false}" != "true" ]; then ops_ready=false; fi
  echo "-c"; echo "ops.$stage.run=$ops_ready"
done
read -r -a status_secrets <<<"$(names "m.ownerFilledSecrets('production').status.join(' ')")"
read -r -a slack_secrets <<<"$(names "m.ownerFilledSecrets('production').statusOptional.join(' ')")"
read -r -a cache_secrets <<<"$(names "m.ownerFilledSecrets('production').ciCache.join(' ')")"
echo "-c"; echo "status.run=$("$here/secrets-ready.sh" eu-west-1 "${status_secrets[@]}")"
echo "-c"; echo "status.slack=$("$here/secrets-ready.sh" eu-west-1 "${slack_secrets[@]}")"
echo "-c"; echo "ciCache.run=$("$here/secrets-ready.sh" "$uae" "${cache_secrets[@]}")"
