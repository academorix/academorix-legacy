#!/usr/bin/env bash
# Prepare (never execute) a CloudFormation change set that brings stack AcademorixBuildBox to build-box.yaml
# (ACA-2388), and fail unless no resource is replaced.
#
# Run with an AWS session for the Figentra account that may read the stack and create change sets
# (the box's own instance role cannot). Executing the change set is a separate go on the stack.
#
#   infra/build-box/cloudformation/change-set.sh            # STACK, AWS_REGION, CHANGE_SET_NAME optional
#
# Exit codes: 0 = change set ready, nothing replaced; 1 = a replacement (or a possible one) is listed;
# 2 = a precondition failed (AMI drift, missing tool, stack not found); 3 = no changes to make.
set -euo pipefail

STACK="${STACK:-AcademorixBuildBox}"
REGION="${AWS_REGION:-eu-west-1}"
NAME="${CHANGE_SET_NAME:-aca-2388-$(date -u +%Y%m%d-%H%M%S)}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEMPLATE="$HERE/build-box.yaml"

die() { echo "change-set: $*" >&2; exit 2; }
command -v aws >/dev/null || die "aws CLI not found"
[ -f "$TEMPLATE" ] || die "template not found: $TEMPLATE"

cfn() { aws cloudformation --region "$REGION" "$@"; }

# The AMI pinned in the template (the UbuntuAmi parameter's Default).
pinned_ami="$(awk '/^  UbuntuAmi:/{p=1;next} p&&/^    Default:/{print $2;exit} p&&/^  [A-Za-z]/{exit}' "$TEMPLATE")"
[[ "$pinned_ami" =~ ^ami-[0-9a-f]{8,17}$ ]] || die "could not read a pinned ami id from UbuntuAmi in $TEMPLATE"

param() { # value of a deployed stack parameter, empty when the stack does not have it
  cfn describe-stacks --stack-name "$STACK" \
    --query "Stacks[0].Parameters[?ParameterKey=='$1'].ParameterValue | [0]" --output text 2>/dev/null |
    sed 's/^None$//'
}
output() {
  cfn describe-stacks --stack-name "$STACK" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue | [0]" --output text | sed 's/^None$//'
}

cfn describe-stacks --stack-name "$STACK" --query 'Stacks[0].StackStatus' --output text >/dev/null ||
  die "stack $STACK not found in $REGION"

# 1. The pinned AMI must be the image the instance runs, or the update would replace the instance.
instance_id="$(output InstanceId)"
[ -n "$instance_id" ] || die "stack $STACK has no InstanceId output"
running_ami="$(aws ec2 describe-instances --region "$REGION" --instance-ids "$instance_id" \
  --query 'Reservations[0].Instances[0].ImageId' --output text)"
[ "$running_ami" = "$pinned_ami" ] ||
  die "instance $instance_id runs $running_ami but the template pins $pinned_ami: fix UbuntuAmi first"

# 2. The launch mapping must keep the size the stack last deployed: before ACA-2388 that is RootGb (60),
#    afterwards RootGbAtLaunch.
launch_root="$(param RootGbAtLaunch)"
[ -n "$launch_root" ] || launch_root="$(param RootGb)"
[ -n "$launch_root" ] || die "could not read the deployed RootGb from $STACK"

echo "change-set: stack=$STACK region=$REGION name=$NAME"
echo "change-set: instance=$instance_id ami=$running_ami (pinned) launch root=${launch_root} GB"

cfn validate-template --template-body "file://$TEMPLATE" >/dev/null

cfn create-change-set \
  --stack-name "$STACK" \
  --change-set-name "$NAME" \
  --change-set-type UPDATE \
  --description "ACA-2388: pin the AMI, DataGb 2048, RootGb 1024 (recorded), 7844 egress rules" \
  --template-body "file://$TEMPLATE" \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameters \
  ParameterKey=UbuntuAmi,ParameterValue="$pinned_ami" \
  ParameterKey=DataGb,ParameterValue=2048 \
  ParameterKey=RootGb,ParameterValue=1024 \
  ParameterKey=RootGbAtLaunch,ParameterValue="$launch_root" \
  ParameterKey=InstanceType,UsePreviousValue=true \
  ParameterKey=VpcCidr,UsePreviousValue=true \
  ParameterKey=SnapshotHourUtc,UsePreviousValue=true \
  ParameterKey=AllowTestbed,UsePreviousValue=true \
  ParameterKey=DataSnapshotId,UsePreviousValue=true \
  >/dev/null

if ! cfn wait change-set-create-complete --stack-name "$STACK" --change-set-name "$NAME" 2>/dev/null; then
  reason="$(cfn describe-change-set --stack-name "$STACK" --change-set-name "$NAME" \
    --query 'StatusReason' --output text)"
  case "$reason" in
    *"didn't contain changes"* | *"No updates"*)
      echo "change-set: no changes: the stack already matches the template ($reason)"
      cfn delete-change-set --stack-name "$STACK" --change-set-name "$NAME"
      exit 3
      ;;
  esac
  die "change set failed: $reason"
fi

cfn describe-change-set --stack-name "$STACK" --change-set-name "$NAME" \
  --query 'Changes[].ResourceChange.{Action:Action,Resource:LogicalResourceId,Type:ResourceType,Replacement:Replacement}' \
  --output table

# Replacement is "True", "Conditional" or "False" (absent for Add / Remove). Anything but False on a Modify fails.
risky="$(cfn describe-change-set --stack-name "$STACK" --change-set-name "$NAME" \
  --query "Changes[?ResourceChange.Action=='Modify' && ResourceChange.Replacement!='False'].ResourceChange.[LogicalResourceId,Replacement]" \
  --output text)"
removed="$(cfn describe-change-set --stack-name "$STACK" --change-set-name "$NAME" \
  --query "Changes[?ResourceChange.Action=='Remove'].ResourceChange.LogicalResourceId" --output text)"

if [ -n "$risky" ] || [ -n "$removed" ]; then
  echo "change-set: NOT SAFE: replacement or removal listed:" >&2
  [ -n "$risky" ] && echo "$risky" >&2
  [ -n "$removed" ] && echo "removed: $removed" >&2
  echo "change-set: left in place for review; delete it with:" >&2
  echo "  aws cloudformation delete-change-set --region $REGION --stack-name $STACK --change-set-name $NAME" >&2
  exit 1
fi

echo "change-set: OK: no resource is replaced or removed. Not executed."
echo "change-set: before the go, read 'Before executing' in infra/build-box/cloudformation/README.md. Then:"
echo "  aws cloudformation execute-change-set --region $REGION --stack-name $STACK --change-set-name $NAME"
