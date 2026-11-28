#!/usr/bin/env bash
# Prepare (never execute) a CloudFormation change set that brings stack AcademorixBuildBox to build-box.yaml
# (ACA-2388), and fail unless no resource is replaced.
#
# Run with an AWS session for the Figentra account that may read the stack and create change sets
# (the box's own instance role cannot). Executing the change set is a separate go on the stack.
#
#   infra/build-box/cloudformation/change-set.sh            # STACK, AWS_REGION, CHANGE_SET_NAME optional
#
# Parameters: UbuntuAmi, DataGb, RootGb and RootGbAtLaunch are set here; every other template parameter keeps its
# deployed value (UsePreviousValue) when the stack has it, and takes the template Default when the stack does not
# (CloudFormation refuses UsePreviousValue for a key the deployed template lacks). Each such new parameter is printed.
#
# Exit codes: 0 = change set ready, nothing replaced; 1 = a replacement (or a possible one) is listed;
# 2 = a precondition failed (AMI drift, missing tool, stack not found, a new parameter without a Default);
# 3 = no changes to make.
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

# The template's parameters in order, one line each: "<key> TAB <1 if it has a Default, else 0> TAB <default>".
# Quotes around the default are dropped ("false" -> false, "" -> empty).
template_params() {
  awk '
    function flush() { if (key != "") printf "%s\t%d\t%s\n", key, has, val; key = "" }
    /^Parameters:[ \t]*$/ { p = 1; next }
    !p { next }
    /^[^ \t#]/ { exit }
    /^  [A-Za-z0-9]+:[ \t]*$/ { flush(); key = $1; sub(/:$/, "", key); has = 0; val = ""; next }
    key != "" && /^    Default:/ {
      v = $0
      sub(/^    Default:[ \t]*/, "", v); sub(/[ \t]+#.*$/, "", v); sub(/[ \t]+$/, "", v)
      if (v ~ /^".*"$/ || v ~ /^\047.*\047$/) v = substr(v, 2, length(v) - 2)
      has = 1; val = v; next
    }
    END { flush() }
  ' "$TEMPLATE"
}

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

# The deployed stack's parameter keys, read once, as " key1 key2 ... ".
live_keys="$(cfn describe-stacks --stack-name "$STACK" --query 'Stacks[0].Parameters[].ParameterKey' --output text)"
[ "$live_keys" = "None" ] && live_keys=""
live_keys=" $(echo "$live_keys" | tr '\t\n' '  ') "
on_stack() { case "$live_keys" in *" $1 "*) return 0 ;; *) return 1 ;; esac }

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

# 3. The parameters. Set here: UbuntuAmi, DataGb, RootGb, RootGbAtLaunch. Others: UsePreviousValue when the stack has
#    the key, otherwise left out so CloudFormation takes the template Default (printed, with what it does).
explicit="UbuntuAmi DataGb RootGb RootGbAtLaunch"
template_list="$(template_params)"
[ -n "$template_list" ] || die "could not read the Parameters of $TEMPLATE"
template_keys=" $(printf '%s\n' "$template_list" | cut -f1 | tr '\n' ' ') "
for key in $explicit; do
  case "$template_keys" in *" $key "*) ;; *) die "parameter $key is set by this script but not in $TEMPLATE" ;; esac
done

# What a new parameter's template default does to the box, as the box runs today.
default_effect() {
  case "$1=$2" in
    AllowTestbed=false) echo "no change: the testbed stays off (no TestbedClient policy, ec2:* stays denied)" ;;
    AllowTestbed=*) echo "CHANGES BEHAVIOUR: the box role gets the testbed policy and loses the ec2:* deny" ;;
    DataSnapshotId=) echo "no change for a /work disk created blank (a SnapshotId change would replace DataVolume: this script then stops)" ;;
    *) echo "not reviewed: read its Description in build-box.yaml and the changes below before the go" ;;
  esac
}

params=(
  "ParameterKey=UbuntuAmi,ParameterValue=$pinned_ami"
  "ParameterKey=DataGb,ParameterValue=2048"
  "ParameterKey=RootGb,ParameterValue=1024"
  "ParameterKey=RootGbAtLaunch,ParameterValue=$launch_root"
)
on_stack RootGbAtLaunch ||
  echo "change-set: new parameter RootGbAtLaunch: set to ${launch_root}, the deployed RootGb (the launch size)"
no_default=""
while IFS=$'\t' read -r key has_default default; do
  case " $explicit " in *" $key "*) continue ;; esac
  if on_stack "$key"; then
    params+=("ParameterKey=$key,UsePreviousValue=true")
  elif [ "$has_default" = 1 ]; then
    shown="$default"
    [ -n "$shown" ] || shown='""'
    echo "change-set: new parameter $key: template default $shown"
    echo "change-set:   $key=$shown: $(default_effect "$key" "$default")"
  else
    no_default="$no_default $key"
  fi
done <<<"$template_list"
[ -z "$no_default" ] ||
  die "new parameter(s)${no_default} not on stack $STACK and without a Default in $TEMPLATE: give each a Default that keeps the box as it runs today"
for key in $live_keys; do
  case "$template_keys" in *" $key "*) ;; *) echo "change-set: stack parameter $key is not in the template: dropped" ;; esac
done

cfn validate-template --template-body "file://$TEMPLATE" >/dev/null

cfn create-change-set \
  --stack-name "$STACK" \
  --change-set-name "$NAME" \
  --change-set-type UPDATE \
  --description "ACA-2388: pin the AMI, DataGb 2048, RootGb 1024 (recorded), 7844 egress rules" \
  --template-body "file://$TEMPLATE" \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameters "${params[@]}" \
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
