#!/usr/bin/env bash
# The ONE manual infra step (ADR 0044 §10, runbook §2). The owner runs it once, from a laptop, with
# admin credentials for the KS account; afterwards only CI deploys (GitHub OIDC, no keys).
#
#   ALERT_EMAIL=you@example.com bash infra/platform/scripts/bootstrap.sh
#
# It:
#   1. checks the account and that the UAE region is enabled;
#   2. creates / updates two IAM policies and runs `cdk bootstrap` in me-central-1, eu-west-1 and
#      us-east-1 with the first instead of AdministratorAccess:
#      - `academorix-cdk-execution` (bootstrap/cdk-execution-policy.json), what CloudFormation may do:
#        no long-lived credentials; no users but the three named ones; secret values only of our own
#        `academorix/*` entries and the ECR pull-through credential; every new role / user only WITH the
#        boundary below; pass, re-trust and assume only our roles (`Academorix*`, `academorix-*`; assume
#        also the CDK deploy and file-publishing roles); no new version of any managed policy but
#        `academorix-bedrock-glm`; the CDK bootstrap roles untouchable; no account / Organizations changes;
#      - `academorix-cdk-boundary` (bootstrap/permissions-boundary.json), the permissions boundary every
#        role and user the stacks create carries (cdk.json `@aws-cdk/core:permissionsBoundary`), with the
#        same denies (secrets: only `academorix/*`);
#      then lists existing roles named `Academorix*` / `academorix-*` that do NOT carry the boundary
#      (another CDK app's, e.g. the video worker's): those names are passable and assumable under the
#      policies above, so each must get the boundary (runbook §2);
#   3. records the alert email (SSM, read by CI) and, if a GitHub OIDC provider already exists (e.g.
#      the video worker's CI stack), its ARN;
#   4. finds account-wide services that already exist and must not be created twice (a GuardDuty
#      detector, an account Access Analyzer, an AWS Config recorder, a multi-region CloudTrail) and
#      records "false" for each in SSM /academorix/infra/security/<flag>, so the security stack skips it;
#   5. checks the repository's OIDC subject includes job_workflow_ref (runbook §3) and warns if not;
#   6. deploys AcademorixInfraCi (the plan role and the deploy roles).
# Safe to run again. Prints no secret.
set -euo pipefail
ACCOUNT="${ACCOUNT:-393764321955}"
: "${ALERT_EMAIL:?set ALERT_EMAIL to the address that should receive infra alerts}"
UAE=me-central-1
REPO="${REPO:-academorix/academorix-legacy}"
POLICY_NAME=academorix-cdk-execution
POLICY_ARN="arn:aws:iam::$ACCOUNT:policy/$POLICY_NAME"
BOUNDARY_NAME=academorix-cdk-boundary
cd "$(dirname "$0")/.."

caller="$(aws sts get-caller-identity --query Account --output text)"
[ "$caller" = "$ACCOUNT" ] || { echo "These credentials are for account $caller, not $ACCOUNT." >&2; exit 1; }
status="$(aws account get-region-opt-status --region-name "$UAE" --query RegionOptStatus --output text)"
case "$status" in ENABLED | ENABLED_BY_DEFAULT) ;; *) echo "Enable $UAE first (Account → AWS Regions); it is $status." >&2; exit 1 ;; esac

upsert_policy() { # name file description
  local name="$1" file="$2" description="$3" arn="arn:aws:iam::$ACCOUNT:policy/$1" doc old count
  echo "== IAM policy $name"
  doc="$(sed "s/ACCOUNT_ID/$ACCOUNT/g" "$file")"
  if aws iam get-policy --policy-arn "$arn" >/dev/null 2>&1; then
    # Keep at most five versions: drop the oldest non-default one first.
    old="$(aws iam list-policy-versions --policy-arn "$arn" \
      --query 'Versions[?IsDefaultVersion==`false`] | sort_by(@, &CreateDate)[0].VersionId' --output text)"
    count="$(aws iam list-policy-versions --policy-arn "$arn" --query 'length(Versions)' --output text)"
    if [ "$count" -ge 5 ] && [ "$old" != "None" ]; then
      aws iam delete-policy-version --policy-arn "$arn" --version-id "$old"
    fi
    aws iam create-policy-version --policy-arn "$arn" --policy-document "$doc" --set-as-default >/dev/null
  else
    aws iam create-policy --policy-name "$name" --policy-document "$doc" --description "$description" >/dev/null
  fi
}
upsert_policy "$BOUNDARY_NAME" bootstrap/permissions-boundary.json \
  "Academorix: permissions boundary on every role and user the CDK stacks create"
upsert_policy "$POLICY_NAME" bootstrap/cdk-execution-policy.json \
  "Academorix CDK CloudFormation execution: no credentials, boundary on every new role, our roles only"

for region in "$UAE" eu-west-1 us-east-1; do
  echo "== cdk bootstrap $region"
  pnpm exec cdk bootstrap "aws://$ACCOUNT/$region" --termination-protection \
    --cloudformation-execution-policies "$POLICY_ARN" \
    -c alertEmail="$ALERT_EMAIL"
done

echo "== roles named Academorix* / academorix-* without the boundary"
unbounded=0
for role in $(aws iam list-roles \
  --query "Roles[?starts_with(RoleName, 'Academorix') || starts_with(RoleName, 'academorix-')].RoleName" --output text); do
  # ListRoles doesn't return the boundary; GetRole does.
  pb="$(aws iam get-role --role-name "$role" --query 'Role.PermissionsBoundary.PermissionsBoundaryArn' --output text)"
  if [ "$pb" != "arn:aws:iam::$ACCOUNT:policy/$BOUNDARY_NAME" ]; then
    unbounded=$((unbounded + 1))
    echo "!! $role (boundary: ${pb/None/none})"
  fi
done
if [ "$unbounded" -gt 0 ]; then
  echo "!! $unbounded role(s) above use our name prefixes without the boundary. The deploy pipeline may pass,"
  echo "   re-trust and assume roles with these prefixes, so each is a way round the boundary until its CDK app"
  echo "   sets @aws-cdk/core:permissionsBoundary and redeploys (apps/academorix/help/src/internal/runbooks/infra-platform.md §2)."
else
  echo "   none"
fi

put() { aws ssm put-parameter --region "$UAE" --name "$1" --type String --value "$2" --overwrite >/dev/null; }
put /academorix/infra/alert-email "$ALERT_EMAIL"

echo "== account-wide services that already exist"
ours() { # logical type → physical ids in AcademorixSecurity
  aws cloudformation describe-stack-resources --region "$UAE" --stack-name AcademorixSecurity \
    --query "StackResources[?ResourceType=='$1'].PhysicalResourceId" --output text 2>/dev/null || true
}
flag_off() { echo "   $1 already exists ($2): the security stack will not create another"; put "/academorix/infra/security/$1" false; }
det="$(aws guardduty list-detectors --region "$UAE" --query 'DetectorIds[0]' --output text)"
if [ "$det" != "None" ] && [ -n "$det" ] && [[ " $(ours AWS::GuardDuty::Detector) " != *" $det "* ]]; then flag_off guardDutyDetector "$det"; fi
for a in $(aws accessanalyzer list-analyzers --region "$UAE" --type ACCOUNT --query 'analyzers[].name' --output text); do
  [ "$a" != "academorix-account" ] && flag_off accessAnalyzer "$a"
done
for r in $(aws configservice describe-configuration-recorders --region "$UAE" --query 'ConfigurationRecorders[].name' --output text); do
  [ "$r" != "academorix" ] && flag_off awsConfig "$r"
done
for t in $(aws cloudtrail describe-trails --region "$UAE" --query 'trailList[?IsMultiRegionTrail].Name' --output text); do
  [ "$t" != "academorix-account-trail" ] && flag_off cloudTrail "$t"
done

args=(-c "alertEmail=$ALERT_EMAIL")
existing="$(aws iam list-open-id-connect-providers \
  --query "OpenIDConnectProviderList[?ends_with(Arn, '/token.actions.githubusercontent.com')].Arn" --output text)"
ours_oidc="$(aws cloudformation describe-stack-resources --region "$UAE" --stack-name AcademorixInfraCi \
  --query "StackResources[?ResourceType=='AWS::IAM::OIDCProvider'].PhysicalResourceId" --output text 2>/dev/null || true)"
if [ -n "$existing" ] && [ "$existing" != "None" ] && [ "$existing" != "$ours_oidc" ]; then
  echo "== reusing the existing GitHub OIDC provider $existing"
  put /academorix/infra/github-oidc-provider-arn "$existing"
  args+=(-c "githubOidcProviderArn=$existing")
fi

if command -v gh >/dev/null 2>&1; then
  keys="$(gh api "repos/$REPO/actions/oidc/customization/sub" --jq '.include_claim_keys // [] | join(",")' 2>/dev/null || true)"
  case ",$keys," in
    *,job_workflow_ref,*) echo "== OIDC subject includes job_workflow_ref: ok" ;;
    *) echo "!! The repository's OIDC subject does not include job_workflow_ref yet: deploys will be refused"
       echo "   until you run the command in apps/academorix/help/src/internal/runbooks/infra-platform.md §3." ;;
  esac
fi

echo "== deploy AcademorixInfraCi"
pnpm exec cdk deploy AcademorixInfraCi "${args[@]}" --require-approval broadening
echo
echo "Done. CI now deploys everything else: merge to main, then approve the production gate."
