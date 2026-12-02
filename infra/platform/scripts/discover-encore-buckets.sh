#!/usr/bin/env bash
# Prints the Encore upload buckets of one stage as a comma-separated list (ADR 0044 §5), for
# `-c uploadBuckets.<stage>=…`. Read-only: bucket names, regions and tags; never an object.
#
#   scripts/discover-encore-buckets.sh staging|production
#
# Encore names the buckets it provisions itself, so their names are only known after it has. Order:
#   1. A pin: SSM parameter /academorix/infra/<stage>/encore-upload-buckets (StringList), set by the
#      owner only if discovery can't tell (runbook §6). Each pinned bucket must exist in the region.
#   2. Discovery: for each logical upload bucket in src/config.ts (ENCORE_UPLOAD_BUCKETS, e.g.
#      care-files), the buckets in the UAE region whose name contains it AND whose name or tags
#      name the Encore environment (staging-aws / production-aws). Our own buckets (academorix-*) are
#      skipped.
# Exactly one match per logical bucket is protected. More than one: the script fails, so a deploy
# never guesses. None: for staging a warning (Encore hasn't provisioned it yet) and the bucket is left
# out; for PRODUCTION the script fails — an unscanned production upload bucket must be a decision,
# not an accident: pin the names, or pin "none" while production-aws doesn't exist yet (runbook §6).
set -euo pipefail

stage="${1:?usage: discover-encore-buckets.sh staging|production}"
region="${AWS_REGION:-me-central-1}"
case "$stage" in
  staging) envname="staging-aws" ;;
  production) envname="production-aws" ;;
  *) echo "stage must be staging or production" >&2; exit 2 ;;
esac
here="$(cd "$(dirname "$0")/.." && pwd)"
logical="$(cd "$here" && node --no-warnings -e \
  'import("./src/config.ts").then((m) => console.log(m.ENCORE_UPLOAD_BUCKETS.join(" ")))')"

warn() { echo "::warning::$*" >&2; }
fail() { echo "::error::$*" >&2; exit 1; }

bucket_region() {
  local r
  r="$(aws s3api get-bucket-location --bucket "$1" --query LocationConstraint --output text 2>/dev/null)" || return 1
  [ "$r" = "None" ] || [ -z "$r" ] && r="us-east-1"
  echo "$r"
}

pin="$(aws ssm get-parameter --region "$region" --name "/academorix/infra/$stage/encore-upload-buckets" \
  --query Parameter.Value --output text 2>/dev/null || true)"
if [ "$pin" = "none" ]; then
  echo "::warning::$stage: no Encore upload bucket is protected (SSM pin is \"none\")" >&2
  echo ""
  exit 0
fi
if [ -n "$pin" ] && [ "$pin" != "None" ]; then
  out=()
  IFS=',' read -r -a pinned <<<"$pin"
  for b in "${pinned[@]}"; do
    b="$(echo "$b" | xargs)"; [ -z "$b" ] && continue
    r="$(bucket_region "$b")" || fail "pinned bucket $b does not exist or is not readable"
    [ "$r" = "$region" ] || fail "pinned bucket $b is in $r, not $region (UAE data stays in the UAE)"
    out+=("$b")
  done
  (IFS=','; echo "${out[*]}")
  exit 0
fi

all="$(aws s3api list-buckets --query 'Buckets[].Name' --output text | tr '\t' '\n')"
found=()
for name in $logical; do
  matches=()
  while IFS= read -r b; do
    [ -z "$b" ] && continue
    case "$b" in academorix-*) continue ;; esac
    r="$(bucket_region "$b")" || continue
    [ "$r" = "$region" ] || continue
    if [[ "$b" == *"$envname"* ]]; then matches+=("$b"); continue; fi
    tags="$(aws s3api get-bucket-tagging --bucket "$b" --query 'TagSet[].Value' --output text 2>/dev/null || true)"
    if printf '%s\n' $tags | grep -qx -- "$envname"; then matches+=("$b"); fi
  done < <(printf '%s\n' "$all" | grep -F -- "$name" || true)
  case "${#matches[@]}" in
    0)
      if [ "$stage" = production ]; then
        fail "no Encore $envname bucket for '$name' in $region. Production must not deploy with an unscanned upload bucket: pin the bucket name (or \"none\" until Encore provisions production-aws) in SSM /academorix/infra/$stage/encore-upload-buckets (runbook §6)"
      fi
      warn "no Encore $envname bucket for '$name' in $region yet; it is not protected until Encore provisions it" ;;
    1) found+=("${matches[0]}") ;;
    *) fail "several buckets match '$name' for $envname: ${matches[*]}. Pin the right one in SSM /academorix/infra/$stage/encore-upload-buckets (runbook §6)" ;;
  esac
done
(IFS=','; echo "${found[*]:-}")
