#!/usr/bin/env bash
# Academorix file contract:
# Purpose: the CDK bootstrap of the production-selfhost app in the KS account, in one region: a GCC region (me-central-1 by default, me-south-1) or, only with --interim-eu, an interim EU region: eu-south-1 Milan (preferred) or eu-west-3 Paris (fallback) (ACA-3137 part B, CTO rulings 2 Dec, owner FIG-88 3 Dec): its own qualifier `acashp` and toolkit stack, with CloudFormation limited to the execution policy `academorix-selfhost-cdk-execution` and bounded by the selfhost permissions boundary `academorix-selfhost-boundary`. Two document pairs (CTO, 3 Dec): the DEFAULT pair bootstrap/selfhost-boundary.json + bootstrap/cdk-execution-policy.json (GCC only), and the EU-interim pair bootstrap/selfhost-boundary-eu-interim.json + bootstrap/cdk-execution-policy-eu-interim.json (GCC plus eu-south-1, eu-west-3), applied only with --interim-eu.
# Boundary: PREPARED ONLY - AWAITING THE OWNER'S YES (RUNBOOK-PROD.md section 2). No agent runs it. It refuses to run without OWNER_YES_FIG88 (the FIG-88 entry recording the owner's yes) and an explicit ACCOUNT. infra/platform's bootstrap files and its boundary `academorix-cdk-boundary` are not touched.
# Runtime: bash (a person with admin credentials for the KS account; the CTO, after the owner's yes)
# Governing contract: infra/selfhost/RUNBOOK-PROD.md
#
#   OWNER_YES_FIG88=<entry> ACCOUNT=<KS account id> bash infra/selfhost/bootstrap/bootstrap.sh [region] [--interim-eu]
#
# The region is the first argument, else SELFHOST_REGION, else me-central-1. A GCC region is
# accepted (me-central-1 or me-south-1; residency rule). eu-south-1 (Milan, the owner's choice) and
# eu-west-3 (Paris, the fallback) are the owner's INTERIM EU regions (FIG-88, 3 Dec: me-south-1
# unreachable, me-central-1 impaired): they are outside the GCC and are accepted only with
# --interim-eu (or INTERIM_EU=1), with a loud warning naming the region; the interim flag with a GCC
# region is refused too. Anything else is refused before any AWS call. Production in Bahrain:
# `... bootstrap.sh me-south-1`; interim EU: `... bootstrap.sh eu-south-1 --interim-eu` (Paris:
# `... bootstrap.sh eu-west-3 --interim-eu`). eu-south-1, like me-south-1, is an opt-in region: the
# account must have it enabled first (RUNBOOK-PROD.md §1a, §2). The qualifier and the toolkit stack
# name are the same in every region (CDK bootstrap resources are per region).
#
# The two IAM policies are GLOBAL (one document each for every region), so the run's flag picks the
# documents it applies:
#   - without --interim-eu (a GCC region): the DEFAULT pair, selfhost-boundary.json and
#     cdk-execution-policy.json, which allow me-central-1 and me-south-1 only;
#   - with --interim-eu (an EU region): the EU-interim pair, selfhost-boundary-eu-interim.json and
#     cdk-execution-policy-eu-interim.json, which allow the two GCC regions plus eu-south-1 and
#     eu-west-3.
# The last run wins for every region: a GCC run re-applies the GCC-only documents and so takes the
# EU regions out of the boundary again (step 1 of the move back, RUNBOOK-PROD.md §1a). While a
# stack still runs in an EU region, a GCC run cuts it off; run the GCC bootstrap only when the
# move back starts.
#
# It:
#   1. checks the credentials are for ACCOUNT;
#   2. creates / updates the IAM policy `academorix-selfhost-boundary` from selfhost-boundary.json
#      (or selfhost-boundary-eu-interim.json with --interim-eu):
#      the ceiling of the CloudFormation execution role and of every role the stacks create (the
#      listed services only with aws:RequestedRegion in me-central-1 / me-south-1, plus eu-south-1 /
#      eu-west-3 in the EU-interim document, iam / sts exempt; denies on
#      Organizations, account, billing, Cost Explorer, budget writes, users, access keys, login
#      profiles, changes to this policy and removing a boundary; iam:CreateRole and
#      iam:PutRolePermissionsBoundary only with this boundary);
#   3. creates / updates the IAM policy `academorix-selfhost-cdk-execution` from
#      cdk-execution-policy.json (or cdk-execution-policy-eu-interim.json with --interim-eu;
#      attached to the CloudFormation execution role);
#   4. creates the edge reader IAM users (READER_USERS) with that boundary and no policy or key:
#      the boundary denies iam:CreateUser to CloudFormation, so the Data stack only attaches their
#      read policy by name;
#   5. runs `cdk bootstrap` in the region with qualifier `acashp` (cdk.json sets the same), toolkit
#      stack `CDKToolkit-AcademorixSelfhost`, termination protection on and
#      `--custom-permissions-boundary academorix-selfhost-boundary`.
# Safe to run again. Prints no secret.
set -euo pipefail
: "${OWNER_YES_FIG88:?PREPARED ONLY: set OWNER_YES_FIG88 to the FIG-88 entry recording the owner yes for the selfhost bootstrap}"
: "${ACCOUNT:?set ACCOUNT to the KS account id (12 digits)}"
[[ "$ACCOUNT" =~ ^[0-9]{12}$ ]] || { echo "ACCOUNT must be 12 digits." >&2; exit 1; }
INTERIM="${INTERIM_EU:-}"
POSITIONAL=()
for arg in "$@"; do
  case "$arg" in
    --interim-eu) INTERIM=1 ;;
    -*)
      echo "refused: unknown option '$arg' (usage: bootstrap.sh [region] [--interim-eu])" >&2
      exit 2
      ;;
    *) POSITIONAL+=("$arg") ;;
  esac
done
[ "${#POSITIONAL[@]}" -le 1 ] || { echo "refused: one region at most (usage: bootstrap.sh [region] [--interim-eu])" >&2; exit 2; }
REGION="${POSITIONAL[0]:-${SELFHOST_REGION:-me-central-1}}"
case "$INTERIM" in "" | 0) INTERIM="" ;; 1) ;; *) echo "refused: INTERIM_EU must be 1 or unset" >&2; exit 2 ;; esac
CTX_INTERIM=()
# The DEFAULT (GCC-only) document pair; the EU-interim pair replaces it below only with the flag.
BOUNDARY_DOC=bootstrap/selfhost-boundary.json
POLICY_DOC=bootstrap/cdk-execution-policy.json
REGIONS_TEXT="GCC only: me-central-1, me-south-1"
case "$REGION" in
  me-central-1 | me-south-1)
    if [ -n "$INTERIM" ]; then
      echo "refused: --interim-eu / INTERIM_EU=1 is only for an interim EU region (eu-south-1, eu-west-3); $REGION is a GCC region (drop the flag)." >&2
      exit 2
    fi
    ;;
  eu-south-1 | eu-west-3)
    if [ -z "$INTERIM" ]; then
      echo "refused: region '$REGION' is not a GCC region (residency rule: me-central-1 or me-south-1). It is an interim EU region of the owner (FIG-88, 3 Dec) and needs --interim-eu (or INTERIM_EU=1)." >&2
      exit 2
    fi
    echo "!!!!! WARNING: INTERIM EU REGION $REGION: personal data would be stored OUTSIDE THE GCC (residency gap). No real academy data (no Oryx import) until the owner signs the interim wording (RUNBOOK-PROD.md section 1a). !!!!!" >&2
    CTX_INTERIM=(-c interimEu=true)
    BOUNDARY_DOC=bootstrap/selfhost-boundary-eu-interim.json
    POLICY_DOC=bootstrap/cdk-execution-policy-eu-interim.json
    REGIONS_TEXT="GCC (me-central-1, me-south-1) and interim EU (eu-south-1, eu-west-3)"
    ;;
  *)
    echo "refused: region '$REGION' is not a GCC region; production-selfhost runs in me-central-1 or me-south-1 only (residency rule; eu-south-1 or eu-west-3 only as an interim EU region with --interim-eu)." >&2
    exit 2
    ;;
esac
QUALIFIER=acashp
TOOLKIT=CDKToolkit-AcademorixSelfhost
POLICY_NAME=academorix-selfhost-cdk-execution
POLICY_ARN="arn:aws:iam::$ACCOUNT:policy/$POLICY_NAME"
BOUNDARY_NAME=academorix-selfhost-boundary
BOUNDARY_ARN="arn:aws:iam::$ACCOUNT:policy/$BOUNDARY_NAME"
# One read-only user per public Encore bucket (src/config.ts edgeReaderUserName).
READER_USERS=(academorix-shp-brand-assets-reader)
cd "$(dirname "$0")/.."

caller="$(aws sts get-caller-identity --query Account --output text)"
[ "$caller" = "$ACCOUNT" ] || { echo "These credentials are for account $caller, not $ACCOUNT." >&2; exit 1; }

# Creates the policy from the document file $3, or adds a version (keeping at most 5) when it exists.
upsert_policy() {
  local name="$1" description="$2" arn="arn:aws:iam::$ACCOUNT:policy/$1" count old doc
  doc="$(sed "s/ACCOUNT_ID/$ACCOUNT/g" "$3")"
  if aws iam get-policy --policy-arn "$arn" >/dev/null 2>&1; then
    count="$(aws iam list-policy-versions --policy-arn "$arn" --query 'length(Versions)' --output text)"
    # Oldest non-default version (no backquoted JMESPath literal: bash -n rejects it inside "$(…)").
    old="$(aws iam list-policy-versions --policy-arn "$arn" \
      --query 'sort_by(Versions[?!IsDefaultVersion], &CreateDate)[0].VersionId' --output text)"
    if [ "$count" -ge 5 ] && [ "$old" != "None" ]; then
      aws iam delete-policy-version --policy-arn "$arn" --version-id "$old"
    fi
    aws iam create-policy-version --policy-arn "$arn" --policy-document "$doc" --set-as-default >/dev/null
  else
    aws iam create-policy --policy-name "$name" --policy-document "$doc" --description "$description" >/dev/null
  fi
}

echo "== IAM policies $BOUNDARY_NAME ($BOUNDARY_DOC) + $POLICY_NAME ($POLICY_DOC): $REGIONS_TEXT (FIG-88: $OWNER_YES_FIG88)"
upsert_policy "$BOUNDARY_NAME" \
  "Academorix production-selfhost permissions boundary (ACA-3137): $REGIONS_TEXT, no account or billing changes, no users or keys" \
  "$BOUNDARY_DOC"
upsert_policy "$POLICY_NAME" \
  "Academorix production-selfhost CDK execution (ACA-3137): listed services in $REGIONS_TEXT, our roles only" \
  "$POLICY_DOC"

echo "== edge reader users (boundary $BOUNDARY_NAME, no policy, no key)"
for user in "${READER_USERS[@]}"; do
  if aws iam get-user --user-name "$user" >/dev/null 2>&1; then
    aws iam put-user-permissions-boundary --user-name "$user" --permissions-boundary "$BOUNDARY_ARN"
  else
    aws iam create-user --user-name "$user" --permissions-boundary "$BOUNDARY_ARN" >/dev/null
  fi
done

echo "== cdk bootstrap $REGION (qualifier $QUALIFIER)"
pnpm exec cdk bootstrap "aws://$ACCOUNT/$REGION" \
  --qualifier "$QUALIFIER" --toolkit-stack-name "$TOOLKIT" --termination-protection \
  --cloudformation-execution-policies "$POLICY_ARN" \
  --custom-permissions-boundary "$BOUNDARY_NAME" -c account="$ACCOUNT" -c region="$REGION" \
  ${CTX_INTERIM[@]+"${CTX_INTERIM[@]}"}
echo "Done. Deploy order and the apply gate: infra/selfhost/RUNBOOK-PROD.md §10."
