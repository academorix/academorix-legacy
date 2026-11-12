#!/usr/bin/env bash
# The ONE manual infra step (ADR 0044 §10, runbook §2). The owner runs it once, from a laptop, with
# admin credentials for the KS account; afterwards only CI deploys (GitHub OIDC, no keys).
#
#   ALERT_EMAIL=you@example.com bash infra/platform/scripts/bootstrap.sh
#
# It: checks the account and the opt-in UAE region; runs `cdk bootstrap` in me-central-1,
# eu-west-1 and us-east-1; records the alert email (SSM, read by CI) and, if a GitHub OIDC provider
# already exists (e.g. from the video worker's CI stack), its ARN; then deploys AcademorixInfraCi
# (the plan role and the staging / production deploy roles). Safe to run again.
set -euo pipefail
ACCOUNT="${ACCOUNT:-393764321955}"
: "${ALERT_EMAIL:?set ALERT_EMAIL to the address that should receive infra alerts}"
UAE=me-central-1
cd "$(dirname "$0")/.."

caller="$(aws sts get-caller-identity --query Account --output text)"
[ "$caller" = "$ACCOUNT" ] || { echo "These credentials are for account $caller, not $ACCOUNT." >&2; exit 1; }
status="$(aws account get-region-opt-status --region-name "$UAE" --query RegionOptStatus --output text)"
case "$status" in ENABLED | ENABLED_BY_DEFAULT) ;; *) echo "Enable $UAE first (Account → AWS Regions); it is $status." >&2; exit 1 ;; esac

for region in "$UAE" eu-west-1 us-east-1; do
  echo "== cdk bootstrap $region"
  pnpm exec cdk bootstrap "aws://$ACCOUNT/$region" --termination-protection \
    --cloudformation-execution-policies arn:aws:iam::aws:policy/AdministratorAccess \
    -c alertEmail="$ALERT_EMAIL"
done

aws ssm put-parameter --region "$UAE" --name /academorix/infra/alert-email --type String \
  --value "$ALERT_EMAIL" --overwrite >/dev/null

args=(-c "alertEmail=$ALERT_EMAIL")
existing="$(aws iam list-open-id-connect-providers \
  --query "OpenIDConnectProviderList[?ends_with(Arn, '/token.actions.githubusercontent.com')].Arn" --output text)"
ours="$(aws cloudformation describe-stack-resources --region "$UAE" --stack-name AcademorixInfraCi \
  --query "StackResources[?ResourceType=='AWS::IAM::OIDCProvider'].PhysicalResourceId" --output text 2>/dev/null || true)"
if [ -n "$existing" ] && [ "$existing" != "None" ] && [ "$existing" != "$ours" ]; then
  echo "== reusing the existing GitHub OIDC provider $existing"
  aws ssm put-parameter --region "$UAE" --name /academorix/infra/github-oidc-provider-arn --type String \
    --value "$existing" --overwrite >/dev/null
  args+=(-c "githubOidcProviderArn=$existing")
fi

echo "== deploy AcademorixInfraCi"
pnpm exec cdk deploy AcademorixInfraCi "${args[@]}" --require-approval broadening
echo
echo "Done. CI now deploys everything else: merge to main, then approve the production job."
