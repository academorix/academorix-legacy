#!/usr/bin/env bash
# The CDK context for the video worker app, one argument per line (the same contract as
# infra/platform/scripts/ci-context.sh, ADR 0044 §10 / ADR 0045):
#
#   mapfile -t CTX < <(infra/video-analysis/scripts/ci-context.sh worker staging)
#   cdk deploy AcademorixVideoWorker-staging "${CTX[@]}"
#
#   worker <stage>  stage, region (AWS_REGION, default me-central-1), imageTag (IMAGE_TAG, else
#                   GITHUB_SHA) and encoreServiceRoleArn (VIDEO_ENCORE_ROLE_ARN, the GitHub
#                   Environment secret). No AWS call.
#   ci <stages>     the owner's one-time `cdk deploy AcademorixVideoCi`: stack=ci, stages, region and
#                   githubOidcProviderArn, found with read-only calls: SSM
#                   /academorix/infra/github-oidc-provider-arn (the platform's bootstrap.sh records a
#                   provider that existed before it), else the account's provider for
#                   token.actions.githubusercontent.com (the platform's AcademorixInfraCi made it),
#                   else nothing (this stack creates one). The caller must be in the pinned account.
# ACCOUNT=<12 digits> overrides the pinned account (src/config.ts DEFAULT_ACCOUNT) in both modes.
# A missing value or any AWS error fails the script; nothing secret is read or printed.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
region="${AWS_REGION:-me-central-1}"
ctx() { echo "-c"; echo "$1"; }
fail() { echo "::error::ci-context: $1" >&2; exit 1; }
default_account() { (cd "$here/.." && node --no-warnings -e "import('./src/config.ts').then((m) => console.log(m.DEFAULT_ACCOUNT))"); }

mode="${1:-}"
case "$mode" in
  worker)
    stage="${2:-}"
    case "$stage" in staging | production) ;; *) fail "usage: ci-context.sh worker staging|production" ;; esac
    tag="${IMAGE_TAG:-${GITHUB_SHA:-}}"
    [ -n "$tag" ] || fail "IMAGE_TAG (or GITHUB_SHA) is not set"
    [ -n "${VIDEO_ENCORE_ROLE_ARN:-}" ] || fail "VIDEO_ENCORE_ROLE_ARN is not set in the $stage environment"
    [[ "$VIDEO_ENCORE_ROLE_ARN" =~ ^arn:aws:iam::[0-9]{12}:role/.+ ]] || fail "VIDEO_ENCORE_ROLE_ARN is not an IAM role ARN"
    ctx "stage=$stage"
    ctx "region=$region"
    ctx "imageTag=$tag"
    ctx "encoreServiceRoleArn=$VIDEO_ENCORE_ROLE_ARN"
    if [ -n "${ACCOUNT:-}" ]; then ctx "account=$ACCOUNT"; fi
    ;;
  ci)
    stages="${2:-}"
    [[ "$stages" =~ ^(staging|production)(,(staging|production))?$ ]] || fail "usage: ci-context.sh ci staging|production|staging,production"
    account="${ACCOUNT:-$(default_account)}"
    caller="$(aws sts get-caller-identity --query Account --output text)"
    [ "$caller" = "$account" ] || fail "these credentials are for account $caller, not $account"
    ctx "stack=ci"
    ctx "stages=$stages"
    ctx "region=$region"
    if [ -n "${ACCOUNT:-}" ]; then ctx "account=$ACCOUNT"; fi
    if out="$(aws ssm get-parameter --region me-central-1 --name /academorix/infra/github-oidc-provider-arn \
      --query Parameter.Value --output text 2>&1)"; then
      ctx "githubOidcProviderArn=$out"
    elif ! grep -q ParameterNotFound <<<"$out"; then
      fail "/academorix/infra/github-oidc-provider-arn: $out"
    else
      arn="arn:aws:iam::$account:oidc-provider/token.actions.githubusercontent.com"
      if out="$(aws iam get-open-id-connect-provider --open-id-connect-provider-arn "$arn" --query Url --output text 2>&1)"; then
        ctx "githubOidcProviderArn=$arn"
      elif ! grep -q NoSuchEntity <<<"$out"; then
        fail "the account's GitHub OIDC provider: $out"
      fi
    fi
    ;;
  *) fail "usage: ci-context.sh worker <stage> | ci <stages>" ;;
esac
