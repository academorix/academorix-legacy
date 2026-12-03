#!/usr/bin/env bash
# Academorix file contract:
# Purpose: the CDK bootstrap of the production-selfhost app in the KS account, in one region: the GCC region (me-central-1; required, no default) or, only with --interim-eu, the interim EU region eu-south-1 (every region in infra/selfhost/unsigned-regions.txt, eu-west-3 and me-south-1, is refused until the owner signs it, ACA-3982 waves r6, r7) (ACA-3137 part B, CTO rulings 2 Dec, owner FIG-88 3 Dec): its own qualifier `acashp` and toolkit stack, with CloudFormation limited to the execution policy `academorix-selfhost-cdk-execution` and bounded by the selfhost permissions boundary `academorix-selfhost-boundary`. Two document pairs (CTO, 3 Dec): the DEFAULT pair bootstrap/selfhost-boundary.json + bootstrap/cdk-execution-policy.json (GCC only), and the EU-interim pair bootstrap/selfhost-boundary-eu-interim.json + bootstrap/cdk-execution-policy-eu-interim.json (GCC plus eu-south-1), applied only with --interim-eu, or with --prepare-move-back in a GCC region at the move back.
# Boundary: PREPARED ONLY - AWAITING THE OWNER'S YES (RUNBOOK-PROD.md section 2). No agent runs it. It refuses to run without OWNER_YES_FIG88 (the FIG-88 entry recording the owner's yes) and an explicit ACCOUNT. infra/platform's bootstrap files and its boundary `academorix-cdk-boundary` are not touched.
# Runtime: bash (a person with admin credentials for the KS account; the CTO, after the owner's yes)
# Governing contract: infra/selfhost/RUNBOOK-PROD.md
#
#   OWNER_YES_FIG88=<entry> ACCOUNT=<KS account id> bash infra/selfhost/bootstrap/bootstrap.sh <region> [--interim-eu | --prepare-move-back | --move-back]
#
# The region is REQUIRED (ACA-3987): the first argument, else SELFHOST_REGION. There is no default:
# without either the run is refused (exit 2) before any AWS call. The GCC region is
# accepted (me-central-1; residency rule). eu-south-1 (Milan, the owner's choice) is
# the owner's INTERIM EU region (FIG-88, 3 Dec: me-south-1 unreachable, me-central-1 impaired): it is
# outside the GCC and is accepted only with --interim-eu (or INTERIM_EU=1), with a loud warning naming
# the region; the interim flag with a GCC region is refused too. Every region in the unsigned-region
# gate infra/selfhost/unsigned-regions.txt (eu-west-3, me-south-1; ACA-3982 waves r6, r7) is REFUSED
# first, with or without any flag: runway.yaml regions.data does not list it and it needs the owner's
# signature (me-south-1 also needs to be reachable) before any use; a missing gate file refuses every
# region. Anything else is refused before any AWS call. Interim EU:
# `... bootstrap.sh eu-south-1 --interim-eu`. eu-south-1 is an opt-in region: the
# account must have it enabled first (RUNBOOK-PROD.md §1a, §2). The qualifier and the toolkit stack
# name are the same in every region (CDK bootstrap resources are per region).
#
# The two IAM policies are GLOBAL (one document each for every region), so the run's flag picks the
# documents it applies:
#   - without --interim-eu (a GCC region): the DEFAULT pair, selfhost-boundary.json and
#     cdk-execution-policy.json, which allow me-central-1 only;
#   - with --interim-eu (an EU region): the EU-interim pair, selfhost-boundary-eu-interim.json and
#     cdk-execution-policy-eu-interim.json, which allow the GCC region plus eu-south-1.
# The last run wins for every region: a GCC run re-applies the GCC-only documents and so takes the
# EU regions out of the boundary again. While a stack still runs in an EU region, a GCC run cuts it
# off, so the GCC re-apply is the LAST step of the move back (RUNBOOK-PROD.md §1b).
#
# EU guard (CTO, 3 Dec): a GCC run (no --interim-eu) first checks eu-south-1 and eu-west-3 with
# read-only CloudFormation calls (describe-stacks) and is REFUSED while either region still holds
# the selfhost CDK toolkit stack (qualifier `acashp`) or any AcademorixSelfhost* stack. It fails
# closed: when the check cannot run (no credentials, a region error, a timeout) the run is refused.
# Only --move-back (a GCC region, never with --interim-eu) skips the toolkit part: it is the last
# step of the move back and is itself refused while any AcademorixSelfhost* app stack still exists
# in either EU region (destroy them first, §1b step 3); a toolkit stack left there is allowed. The
# --interim-eu path runs no guard.
#
# --prepare-move-back (CTO, 3 Dec; RUNBOOK-PROD.md §1b step 1): a GCC region only, never with
# --interim-eu or --move-back. It is allowed while EU stacks exist and runs no EU guard, because it
# applies the EU-INTERIM pair (the superset: GCC plus eu-south-1), so the EU stacks are
# never cut off, and it creates / updates the CDK toolkit stack in the Gulf region for the restore
# of step 1. It never applies the default pair; the final `--move-back` run does that, last.
#
# It:
#   1. checks the credentials are for ACCOUNT, then (GCC runs, not --prepare-move-back) the EU guard above;
#   2. creates / updates the IAM policy `academorix-selfhost-boundary` from selfhost-boundary.json
#      (or selfhost-boundary-eu-interim.json with --interim-eu or --prepare-move-back):
#      the ceiling of the CloudFormation execution role and of every role the stacks create (the
#      listed services only with aws:RequestedRegion in me-central-1, plus eu-south-1
#      in the EU-interim document, iam / sts exempt; denies on
#      Organizations, account, billing, Cost Explorer, budget writes, users, access keys, login
#      profiles, changes to this policy and removing a boundary; iam:CreateRole and
#      iam:PutRolePermissionsBoundary only with this boundary);
#   3. creates / updates the IAM policy `academorix-selfhost-cdk-execution` from
#      cdk-execution-policy.json (or cdk-execution-policy-eu-interim.json with --interim-eu or
#      --prepare-move-back;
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
MOVE_BACK=""
PREPARE=""
USAGE="usage: bootstrap.sh <region> [--interim-eu | --prepare-move-back | --move-back]"
POSITIONAL=()
for arg in "$@"; do
  case "$arg" in
    --interim-eu) INTERIM=1 ;;
    --move-back) MOVE_BACK=1 ;;
    --prepare-move-back) PREPARE=1 ;;
    -*)
      echo "refused: unknown option '$arg' ($USAGE)" >&2
      exit 2
      ;;
    *) POSITIONAL+=("$arg") ;;
  esac
done
[ "${#POSITIONAL[@]}" -le 1 ] || { echo "refused: one region at most ($USAGE)" >&2; exit 2; }
REGION="${POSITIONAL[0]:-${SELFHOST_REGION:-}}"
if [ -z "$REGION" ]; then
  echo "refused: the region is required, there is no default (ACA-3987). Pass it as the first argument or SELFHOST_REGION: me-central-1 (GCC), or eu-south-1 with --interim-eu ($USAGE)" >&2
  exit 2
fi
case "$INTERIM" in "" | 0) INTERIM="" ;; 1) ;; *) echo "refused: INTERIM_EU must be 1 or unset" >&2; exit 2 ;; esac
# ACA-3982 waves r6, r7: a region without the owner's signature is refused first, with any flag, before
# any AWS call. The ONE gate is infra/selfhost/unsigned-regions.txt (src/config.ts UNSIGNED_REGIONS reads
# the same file; the same words as its unsignedRegionRefusal). An unreadable gate refuses (fail closed).
UNSIGNED_GATE="$(dirname "$0")/../unsigned-regions.txt"
gate_rc=0
grep -qxF -- "$REGION" "$UNSIGNED_GATE" || gate_rc=$?
case "$gate_rc" in
  0)
    echo "refused: region: $REGION is refused: it needs a new owner signature before any use (runway.yaml regions.data does not list it; ACA-3982), with or without --interim-eu" >&2
    exit 2
    ;;
  1) ;;
  *)
    echo "refused: the unsigned-region gate $UNSIGNED_GATE could not be read; it fails closed (ACA-3982)" >&2
    exit 2
    ;;
esac
if [ -n "$MOVE_BACK" ] && [ -n "$INTERIM" ]; then
  echo "refused: --move-back re-applies the GCC-only pair in a GCC region (me-central-1); it never goes with --interim-eu / INTERIM_EU=1." >&2
  exit 2
fi
if [ -n "$PREPARE" ] && [ -n "$INTERIM$MOVE_BACK" ]; then
  echo "refused: --prepare-move-back bootstraps the Gulf toolkit in a GCC region (me-central-1) with the EU-interim pair; it never goes with --interim-eu / INTERIM_EU=1 or --move-back." >&2
  exit 2
fi
CTX_INTERIM=()
# The DEFAULT (GCC-only) document pair; the EU-interim pair replaces it below only with the flag.
BOUNDARY_DOC=bootstrap/selfhost-boundary.json
POLICY_DOC=bootstrap/cdk-execution-policy.json
REGIONS_TEXT="GCC only: me-central-1"
case "$REGION" in
  me-central-1)
    if [ -n "$INTERIM" ]; then
      echo "refused: --interim-eu / INTERIM_EU=1 is only for the interim EU region (eu-south-1); $REGION is a GCC region (drop the flag)." >&2
      exit 2
    fi
    if [ -n "$PREPARE" ]; then
      # The superset pair, so the EU stacks keep running while the Gulf toolkit is made (§1b step 1).
      echo "== --prepare-move-back: the EU-interim pair stays applied (GCC + eu-south-1); the Gulf toolkit is bootstrapped in $REGION. The default pair goes back on last, with --move-back (RUNBOOK-PROD.md §1b)." >&2
      BOUNDARY_DOC=bootstrap/selfhost-boundary-eu-interim.json
      POLICY_DOC=bootstrap/cdk-execution-policy-eu-interim.json
      REGIONS_TEXT="GCC (me-central-1) and interim EU (eu-south-1)"
    fi
    ;;
  eu-south-1)
    if [ -n "$PREPARE" ]; then
      echo "refused: --prepare-move-back is for the Gulf region the stacks move back to (me-central-1), not for $REGION." >&2
      exit 2
    fi
    if [ -z "$INTERIM" ]; then
      echo "refused: region '$REGION' is not a GCC region (residency rule: me-central-1). It is an interim EU region of the owner (FIG-88, 3 Dec) and needs --interim-eu (or INTERIM_EU=1)." >&2
      exit 2
    fi
    echo "!!!!! WARNING: Interim EU hosting ($REGION): personal data is served from the EU under the owner-signed interim package (FIG-88, 3 Dec; RUNBOOK-PROD.md section 1a). !!!!!" >&2
    CTX_INTERIM=(-c interimEu=true)
    BOUNDARY_DOC=bootstrap/selfhost-boundary-eu-interim.json
    POLICY_DOC=bootstrap/cdk-execution-policy-eu-interim.json
    REGIONS_TEXT="GCC (me-central-1) and interim EU (eu-south-1)"
    ;;
  *)
    echo "refused: region '$REGION' is not a GCC region; production-selfhost runs in me-central-1 only (residency rule; eu-south-1 only as the interim EU region with --interim-eu)." >&2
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

# The EU guard (CTO, 3 Dec; header above). Read-only: one describe-stacks per EU region. Not for
# --interim-eu or --prepare-move-back: both apply the EU-interim pair, which cuts nothing off. It still
# checks eu-west-3 (ACA-3982 wave r6: refused as a region above, but a stack made there earlier is
# never cut off unnoticed; the check only reads).
EU_REGIONS=(eu-south-1 eu-west-3)
APP_STACK_PREFIX=AcademorixSelfhost
# Prints "<stack name><TAB><Qualifier parameter, or None>" for every live stack in region $1, and
# fails when the check cannot run (credentials, region, network, timeout).
eu_stacks() {
  aws cloudformation describe-stacks --region "$1" \
    --cli-connect-timeout 20 --cli-read-timeout 60 \
    --query "Stacks[].[StackName, Parameters[?ParameterKey=='Qualifier'].ParameterValue | [0]]" \
    --output text
}
if [ -z "$INTERIM$PREPARE" ]; then
  # Space-separated "<region>/<stack>" lists (strings, not arrays: bash 3.2 and set -u).
  EU_TOOLKITS=""
  EU_APPS=""
  for eu in "${EU_REGIONS[@]}"; do
    if ! listing="$(eu_stacks "$eu")"; then
      echo "refused: the EU guard could not check $eu for selfhost stacks (credentials, region error or timeout). It fails closed: a GCC run would re-apply the GCC-only pair and cut off any stack still running there. Fix the check and run again (RUNBOOK-PROD.md §1b)." >&2
      exit 3
    fi
    while IFS=$'\t' read -r name qualifier; do
      [ -n "$name" ] || continue
      if [ "$qualifier" = "$QUALIFIER" ] || [ "$name" = "$TOOLKIT" ]; then
        EU_TOOLKITS="${EU_TOOLKITS:+$EU_TOOLKITS }$eu/$name"
      elif [[ "$name" == "$APP_STACK_PREFIX"* ]]; then
        EU_APPS="${EU_APPS:+$EU_APPS }$eu/$name"
      fi
    done <<<"$listing"
  done
  if [ -n "$MOVE_BACK" ]; then
    if [ -n "$EU_APPS" ]; then
      echo "refused: --move-back while selfhost app stacks still exist in the EU: $EU_APPS. Restore the data into the GCC stacks, cut over, then cdk destroy the EU stacks and confirm the deletion first (RUNBOOK-PROD.md §1b steps 1-4); --move-back is the last step." >&2
      exit 3
    fi
    echo "== EU guard (--move-back): no selfhost app stack in ${EU_REGIONS[*]}${EU_TOOLKITS:+; toolkit left: $EU_TOOLKITS}"
  else
    if [ -n "$EU_TOOLKITS$EU_APPS" ]; then
      echo "refused: the interim EU bootstrap is still in place: ${EU_TOOLKITS}${EU_TOOLKITS:+${EU_APPS:+ }}${EU_APPS}. A GCC run re-applies the GCC-only pair and cuts those stacks off. Follow the move back (RUNBOOK-PROD.md §1b): its last step is 'bootstrap.sh <gcc> --move-back'." >&2
      exit 3
    fi
    echo "== EU guard: no selfhost stack in ${EU_REGIONS[*]}"
  fi
fi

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
