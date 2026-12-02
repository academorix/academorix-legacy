#!/usr/bin/env bash
# The CDK context for a real diff / deploy, one argument per line (ADR 0044 §10):
#
#   mapfile -t CTX < <(infra/platform/scripts/ci-context.sh)
#   cdk deploy <stacks> "${CTX[@]}"
#
# Everything comes from the account itself with read-only calls (the CI roles allow exactly these):
#   alertEmail             SSM /academorix/infra/alert-email (written once by scripts/bootstrap.sh)
#   githubOidcProviderArn  SSM /academorix/infra/github-oidc-provider-arn (only if the provider
#                          existed before this app; bootstrap.sh decides)
#   security.<flag>=false  SSM /academorix/infra/security/<flag> (bootstrap.sh: the account already had one)
#   uploadBuckets.<stage>  scripts/discover-encore-buckets.sh
#   ops.<stage>.run        the owner filled the tunnel token and SMTP key (scripts/secrets-ready.sh,
#                          metadata only) AND set SSM /academorix/infra/<stage>/access-ready to "true"
#                          (Cloudflare Access protects the admin hosts, runbook §5)
#   status.run / .slack, ciCache.run   the same secret check for their secrets
#   alerts.betterStack     the owner filled the Better Stack CloudWatch endpoint (the alerts topic
#                          then sends to Better Stack instead of the alert email, ACA-8)
#   logs.betterStack.<stage>.secret|endpoint|groups|levels   SSM /academorix/infra/<stage>/logs-betterstack/<name>
#                          (owner-set config, no secret value: the token's Secrets Manager NAME, the Better
#                          Stack source's Firehose endpoint, the Encore log groups, the levels). Passed only
#                          when set; all of secret, endpoint and groups present turns the forwarding stack on (ACA-2954)
#   registry.rule          the Docker Hub credential is filled (the pull-through rule is created)
#   registry.ready         … AND the owner set SSM /academorix/infra/registry-verified to "true" after
#                          pulling one image through the cache (runbook §4): the apps switch to it
# Environment: OPS_APPS_STAGING=true also runs the staging ops apps; INFRA_PROFILE=enterprise|lean
# overrides the cost profile (default lean).
# Any AWS error fails the script: it never turns a running service off because a call failed.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
uae=me-central-1
names() { (cd "$here/.." && node --no-warnings -e "import('./src/config.ts').then((m) => console.log($1))"); }
param() { # value, or empty when the parameter doesn't exist; other errors fail
  local out
  if out="$(aws ssm get-parameter --region "$uae" --name "$1" --query Parameter.Value --output text 2>&1)"; then
    echo "$out"
  elif grep -q ParameterNotFound <<<"$out"; then
    echo ""
  else
    echo "::error::ci-context: $1: $out" >&2
    return 1
  fi
}
ctx() { echo "-c"; echo "$1"; }

email="$(param /academorix/infra/alert-email)"
[ -n "$email" ] || { echo "::error::SSM /academorix/infra/alert-email missing: run scripts/bootstrap.sh" >&2; exit 1; }
ctx "alertEmail=$email"
oidc="$(param /academorix/infra/github-oidc-provider-arn)"
if [ -n "$oidc" ]; then ctx "githubOidcProviderArn=$oidc"; fi
if [ -n "${INFRA_PROFILE:-}" ]; then ctx "profile=$INFRA_PROFILE"; fi
for flag in guardDutyDetector accessAnalyzer awsConfig cloudTrail; do
  v="$(param "/academorix/infra/security/$flag")"
  if [ "$v" = "false" ]; then ctx "security.$flag=false"; fi
done

ready() { # region, then secret names
  local region="$1"; shift
  "$here/secrets-ready.sh" "$region" "$@"
}

for stage in staging production; do
  buckets="$(AWS_REGION=$uae "$here/discover-encore-buckets.sh" "$stage")"
  ctx "uploadBuckets.$stage=$buckets"
  read -r -a ops_secrets <<<"$(names "m.ownerFilledSecrets('$stage').opsApps.join(' ')")"
  run="$(ready "$uae" "${ops_secrets[@]}")"
  access="$(param "/academorix/infra/$stage/access-ready")"
  if [ "$access" != "true" ]; then run=false; fi
  if [ "$stage" = staging ] && [ "${OPS_APPS_STAGING:-false}" != "true" ]; then run=false; fi
  ctx "ops.$stage.run=$run"
  for part in secret endpoint groups levels; do
    v="$(param "/academorix/infra/$stage/logs-betterstack/$part")"
    if [ -n "$v" ]; then ctx "logs.betterStack.$stage.$part=$v"; fi
  done
done

read -r -a status_secrets <<<"$(names "m.ownerFilledSecrets('production').status.join(' ')")"
read -r -a slack_secrets <<<"$(names "m.ownerFilledSecrets('production').statusOptional.join(' ')")"
read -r -a cache_secrets <<<"$(names "m.ownerFilledSecrets('production').ciCache.join(' ')")"
read -r -a registry_secrets <<<"$(names "m.ownerFilledSecrets('production').registry.join(' ')")"
status_run="$(ready eu-west-1 "${status_secrets[@]}")"
slack="$(ready eu-west-1 "${slack_secrets[@]}")"
cache_run="$(ready "$uae" "${cache_secrets[@]}")"
registry="$(ready "$uae" "${registry_secrets[@]}")"
ctx "status.run=$status_run"
ctx "status.slack=$slack"
ctx "ciCache.run=$cache_run"
read -r -a alerts_secrets <<<"$(names "m.ownerFilledSecrets('production').alerts.join(' ')")"
ctx "alerts.betterStack=$(ready "$uae" "${alerts_secrets[@]}")"
verified="$(param /academorix/infra/registry-verified)"
ctx "registry.rule=$registry"
if [ "$registry" = "true" ] && [ "$verified" = "true" ]; then ctx "registry.ready=true"; else ctx "registry.ready=false"; fi
