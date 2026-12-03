#!/usr/bin/env bash
# Copy backend secrets from Infisical (/services/backend) into SSM Parameter Store for the
# self-hosted backend (Plan B, ACA-3137): one SecureString per Encore secret("Name") at
# /academorix/selfhost/<stage>/secrets/<Name>, the path production-selfhost's academorix-up reads
# into SECRET_JSON (infra/selfhost RUNBOOK-PROD.md §3). The self-host twin of sync-to-encore.sh.
#
# A HUMAN (the owner) runs this, signed in to Infisical and to AWS with the ks-admin profile.
# Values flow Infisical -> a shell variable -> stdin of `aws ssm put-parameter --value
# file:///dev/stdin`; they are never printed, written to a file, put on a command line or in a
# child's environment. Names come from the secret("…") declarations in services/ at the checked-out
# commit, so a new secret is picked up without editing this script.
#
#   bash packages/academorix/cli/src/core/scripts/secrets/sync-to-selfhost-ssm.sh --stage <staging|production> [--region me-central-1] [--region eu-south-1 --interim-eu] [--check | --dry-run] [NAME…]
#   bash packages/academorix/cli/src/core/scripts/secrets/sync-to-selfhost-ssm.sh --stage staging --region eu-north-1 --interim-eu [--check | --dry-run] [NAME…]
#   bash packages/academorix/cli/src/core/scripts/secrets/sync-to-selfhost-ssm.sh --stage staging --dry-run
#   bash packages/academorix/cli/src/core/scripts/secrets/sync-to-selfhost-ssm.sh --stage staging
#   bash packages/academorix/cli/src/core/scripts/secrets/sync-to-selfhost-ssm.sh --stage production --check
#   bash packages/academorix/cli/src/core/scripts/secrets/sync-to-selfhost-ssm.sh --stage production StripeSecretKey
#   bash packages/academorix/cli/src/core/scripts/secrets/sync-to-selfhost-ssm.sh --stage production --region eu-south-1 --interim-eu --check
#
# Stages: --stage staging reads Infisical env `staging`; --stage production reads `prod`. Nothing
# else is accepted. AWS is always --profile ks-admin and the region of --region: me-central-1 by
# default. Residency rule: GCC only, so any other --region is refused, with one exception: the
# owner's INTERIM EU region while me-south-1 is unreachable (FIG-88, 3 Dec), eu-south-1, accepted
# only together with --interim-eu and announced with a warning on stderr naming the region (outside
# the GCC; RUNBOOK-PROD.md §1a). Every region in the unsigned-region gate
# infra/selfhost/unsigned-regions.txt (eu-west-3, me-south-1; ACA-3982 waves r6, r7) is refused
# first, with or without --interim-eu (runway.yaml regions.data does not list it; it needs the
# owner's signature); an unreadable gate refuses. A second exception is for STAGING only (TEST DATA ONLY; CTO ruling, 3 Dec):
# eu-north-1, where the staging box lives, so a staging roll does not depend on the impaired
# me-central-1. It is accepted only as `--stage staging --region eu-north-1 --interim-eu` (warning
# on stderr) and refused for production in every combination. --interim-eu with any other region
# is refused. The manifest's per-row ssm `region` (packages/academorix/cli/src/config/secrets/manifest.yaml) records
# the default; --region overrides it for this run and the manifest is not rewritten. An AWS_PROFILE /
# AWS_REGION naming anything other than the profile / the chosen region is refused.
#   (default)  write every declared name (or the NAMEs given) that has a value in Infisical.
#   --check    list the declared names with no parameter in SSM yet: one `aws ssm
#              describe-parameters` (names only; no GetParameter, no Infisical read). Exit 1 if any.
#   --dry-run  list the parameters that WOULD be written; no Infisical read, no AWS call.
# A name whose value is empty or absent in Infisical is skipped and reported as missing (SSM keeps
# what it has). Production SecureStrings use the data key alias/academorix-shp-data (RUNBOOK-PROD
# §3: the host role may decrypt through SSM with that key only). Parameters use the
# Intelligent-Tiering tier, so a value over 4 KB (a certificate, a service-account JSON) is stored
# instead of refused. Exit 0: every value written; 1: a name failed (or --check found missing
# names); 2: usage or a refused setting (nothing read, nothing written).
set -euo pipefail

# xtrace would print every value as it passes through a variable, and allexport would put it in
# the environment of every child (aws included): refuse either before anything is read.
case "$-" in
  *x*)
    set +x
    echo "refused: xtrace (bash -x / set -x / SHELLOPTS) is on; run the script without it" >&2
    exit 2
    ;;
  *a*)
    echo "refused: allexport (set -a / SHELLOPTS) is on; run the script without it" >&2
    exit 2
    ;;
esac

usage() {
  echo "usage: sync-to-selfhost-ssm.sh --stage <staging|production> [--region me-central-1 | --region eu-south-1 --interim-eu | --stage staging --region eu-north-1 --interim-eu] [--check | --dry-run] [NAME…]" >&2
  exit 2
}

stage=""
region_arg=""
interim_eu=""
mode="apply"
requested=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --stage)
      [[ $# -ge 2 ]] || usage
      stage="$2"
      shift 2
      ;;
    --stage=*)
      stage="${1#--stage=}"
      shift
      ;;
    --region)
      [[ $# -ge 2 && -n "$2" ]] || usage
      region_arg="$2"
      shift 2
      ;;
    --region=*)
      region_arg="${1#--region=}"
      [[ -n "$region_arg" ]] || usage
      shift
      ;;
    --interim-eu)
      interim_eu=1
      shift
      ;;
    --check)
      [[ "$mode" == "apply" ]] || usage
      mode="check"
      shift
      ;;
    --dry-run)
      [[ "$mode" == "apply" ]] || usage
      mode="dry-run"
      shift
      ;;
    -h | --help) usage ;;
    -*)
      echo "unknown option '$1'" >&2
      usage
      ;;
    *)
      [[ "$1" =~ ^[A-Za-z0-9_]+$ ]] || {
        echo "not a secret name: '$1'" >&2
        exit 2
      }
      requested+=("$1")
      shift
      ;;
  esac
done

case "$stage" in
  staging) infisical_env="staging" ;;
  production) infisical_env="prod" ;;
  "")
    echo "--stage is required: staging or production" >&2
    usage
    ;;
  *)
    echo "refused: stage '$stage' is not staging or production" >&2
    exit 2
    ;;
esac

# The profile is fixed per the ruling; the region is one of the GCC regions (default me-central-1)
# or, with --interim-eu only, the interim EU region (eu-south-1), or for staging only
# eu-north-1 (the staging box's region, test data only). Every aws call names both, and an
# environment pointing elsewhere is refused rather than silently overridden, so nobody believes
# they wrote to another account or region.
aws_profile="ks-admin"
# ACA-3982 waves r6, r7: a region in the ONE unsigned-region gate (infra/selfhost/unsigned-regions.txt;
# infra/selfhost src/config.ts UNSIGNED_REGIONS reads the same file) is refused first, with any flag,
# before anything is read. An unreadable gate refuses (fail closed).
unsigned_gate="$(dirname "${BASH_SOURCE[0]}")/../../../../../../../infra/selfhost/unsigned-regions.txt"
gate_rc=0
grep -qxF -- "${region_arg:-me-central-1}" "$unsigned_gate" || gate_rc=$?
case "$gate_rc" in
  0)
    echo "refused: region: ${region_arg:-me-central-1} is refused: it needs a new owner signature before any use (runway.yaml regions.data does not list it; ACA-3982), with or without --interim-eu" >&2
    exit 2
    ;;
  1) ;;
  *)
    echo "refused: the unsigned-region gate infra/selfhost/unsigned-regions.txt could not be read; it fails closed (ACA-3982)" >&2
    exit 2
    ;;
esac
case "${region_arg:-me-central-1}" in
  me-central-1)
    if [[ -n "$interim_eu" ]]; then
      echo "refused: --interim-eu is only for the interim EU region (eu-south-1; staging also eu-north-1); '${region_arg:-me-central-1}' is a GCC region (drop --interim-eu)" >&2
      exit 2
    fi
    aws_region="${region_arg:-me-central-1}"
    ;;
  eu-south-1)
    if [[ -z "$interim_eu" ]]; then
      echo "refused: region '$region_arg' is not a GCC region (residency rule: me-central-1); it is an interim EU region of the owner and needs --interim-eu" >&2
      exit 2
    fi
    aws_region="$region_arg"
    echo "WARNING: interim EU region $aws_region: these secrets are stored OUTSIDE THE GCC, under the owner-signed interim EU package (FIG-88, 3 Dec; RUNBOOK-PROD.md §1a)" >&2
    ;;
  eu-north-1)
    # Staging only (test data), and only with the interim flag (CTO ruling, 3 Dec): never production,
    # whatever the flags say.
    if [[ "$stage" != "staging" ]]; then
      echo "refused: region 'eu-north-1' is for staging secrets only (test data); production secrets go to me-central-1 (eu-south-1 only with --interim-eu)" >&2
      exit 2
    fi
    if [[ -z "$interim_eu" ]]; then
      echo "refused: region 'eu-north-1' is not a GCC region (residency rule: me-central-1); staging may use it only with --interim-eu" >&2
      exit 2
    fi
    aws_region="eu-north-1"
    echo "WARNING: interim staging region eu-north-1: staging secrets (TEST DATA ONLY) are stored OUTSIDE THE GCC, next to the staging box (infra/selfhost/RUNBOOK.md)" >&2
    ;;
  *)
    echo "refused: region '$region_arg' is not a GCC region; self-host secrets go to me-central-1 only (eu-south-1 only with --interim-eu; staging also eu-north-1 with --interim-eu)" >&2
    exit 2
    ;;
esac
for var in AWS_PROFILE AWS_DEFAULT_PROFILE; do
  val="${!var:-}"
  if [[ -n "$val" && "$val" != "$aws_profile" ]]; then
    echo "refused: $var is '$val'; this script writes with the $aws_profile profile only (unset $var)" >&2
    exit 2
  fi
done
for var in AWS_REGION AWS_DEFAULT_REGION; do
  val="${!var:-}"
  if [[ -n "$val" && "$val" != "$aws_region" ]]; then
    echo "refused: $var is '$val'; this script writes to $aws_region only (unset $var)" >&2
    exit 2
  fi
done
aws_target=(--profile "$aws_profile" --region "$aws_region")

prefix="/academorix/selfhost/$stage/secrets/"
put_extra=(--tier Intelligent-Tiering)
[[ "$stage" == "production" ]] && put_extra+=(--key-id alias/academorix-shp-data)
vault_path="/services/backend"

root="$(git rev-parse --show-toplevel)"
# shellcheck source=packages/academorix/cli/src/core/scripts/secrets/lib.sh
. "$root/packages/academorix/cli/src/core/scripts/secrets/lib.sh"

# The same discovery as sync-to-encore.sh: every secret("Name") under services/, generated code and
# dependencies excluded.
declared=$(grep -rhoE 'secret\("[A-Za-z0-9_]+"\)' "$root/services" --include='*.ts' \
  --exclude-dir=node_modules --exclude-dir=encore.gen | sed -E 's/secret\("(.*)"\)/\1/' | sort -u)
[[ -n "$declared" ]] || {
  echo "no secret(\"…\") declarations found under $root/services" >&2
  exit 2
}

# One space-separated line (names are [A-Za-z0-9_]+, so word splitting is safe).
declared_line=" $(printf '%s' "$declared" | tr '\n' ' ') "

# NAMEs given on the command line must be declared: a typo is refused before anything is read.
names=""
if [[ ${#requested[@]} -gt 0 ]]; then
  for name in "${requested[@]}"; do
    if [[ "$declared_line" != *" $name "* ]]; then
      echo "refused: $name is not declared as secret(\"$name\") under services/ at this commit" >&2
      exit 2
    fi
    names="$names $name"
  done
else
  names="$declared_line"
fi

if [[ "$mode" == "dry-run" ]]; then
  count=0
  for name in $names; do
    echo "would set  $name  ->  ssm $prefix$name  (from Infisical $infisical_env:$vault_path)"
    count=$((count + 1))
  done
  echo "dry run: $count names; nothing read, nothing written (profile $aws_profile, region $aws_region)"
  exit 0
fi

command -v aws >/dev/null || {
  echo "aws CLI not found" >&2
  exit 1
}

if [[ "$mode" == "check" ]]; then
  # Names only: describe-parameters never returns a value. The CLI pages through every result.
  check_err="$(mktemp)"
  if ! existing="$(aws ssm describe-parameters "${aws_target[@]}" \
    --parameter-filters "Key=Name,Option=BeginsWith,Values=$prefix" \
    --query 'Parameters[].Name' --output text 2>"$check_err")"; then
    echo "aws ssm describe-parameters failed: $(tr '\n' ' ' <"$check_err" | sed -E 's/\x1b\[[0-9;]*m//g' | cut -c1-200)" >&2
    echo "Run 'aws sso login --profile $aws_profile' (or sign in to that profile), then run this again." >&2
    rm -f "$check_err"
    exit 1
  fi
  rm -f "$check_err"
  existing=" $(printf '%s' "$existing" | tr '\t\n' '  ') "
  present_count=0
  absent=()
  for name in $names; do
    if [[ "$existing" == *" $prefix$name "* ]]; then
      present_count=$((present_count + 1))
    else
      absent+=("$name")
    fi
  done
  echo "check: $present_count present, ${#absent[@]} missing in ssm $prefix ($aws_region)"
  for name in ${absent[@]+"${absent[@]}"}; do echo "  missing  $name"; done
  [[ ${#absent[@]} -eq 0 ]] || exit 1
  exit 0
fi

# Apply. Writes from CI are refused: this moves real secrets and is the owner's to run.
if [[ -n "${CI:-}" || -n "${GITHUB_ACTIONS:-}" ]]; then
  echo "refused: CI is set; this script is run by a person, never in CI" >&2
  exit 2
fi
command -v infisical >/dev/null || {
  echo "infisical CLI not found" >&2
  exit 1
}
command -v jq >/dev/null || {
  echo "jq not found (brew install jq)" >&2
  exit 1
}
infisical_project_id

# Names present in the vault. Unlike Encore, SSM needs no placeholder: an empty value is skipped.
list_err="$(mktemp)"
if ! listing="$(infisical secrets --projectId="$INFISICAL_PROJECT_ID" --env="$infisical_env" --path="$vault_path" \
  --silent -o json 2>"$list_err")"; then
  # The CLI's error text (not found, no access, not signed in) never holds a value.
  echo "Infisical $infisical_env:$vault_path: $(tr '\n' ' ' <"$list_err" | sed -E 's/\x1b\[[0-9;]*m//g' | cut -c1-200)" >&2
  echo "Run 'infisical login' (EU: https://eu.infisical.com) or set INFISICAL_TOKEN, then run this again." >&2
  rm -f "$list_err"
  exit 1
fi
rm -f "$list_err"
present=" $(printf '%s' "$listing" | jq -r '.[].secretKey' | tr '\n' ' ')"
unset listing

# The kind of an aws error, from its text; the text itself is never printed (it is the CLI's, but
# nothing it says is needed here).
aws_error_kind() {
  case "$1" in
    *ExpiredToken* | *"Unable to locate credentials"* | *"The config profile"* | *"Token has expired"* | *"Error loading SSO Token"* | *UnrecognizedClient* | *InvalidClientTokenId*)
      echo "auth" ;;
    *AccessDenied* | *"not authorized"*) echo "access denied" ;;
    *"maximum parameter value"* | *"value too long"* | *"ValidationException"*) echo "refused by SSM validation" ;;
    *ParameterLimitExceeded* | *TooManyUpdates* | *Throttl*) echo "SSM limit or throttling" ;;
    *KMS* | *Kms* | *"key-id"*) echo "KMS key not usable" ;;
    *) echo "aws ssm put-parameter refused it" ;;
  esac
}

set_names=()
missing=()
failed=()
stopped=""
for name in $names; do
  if [[ -n "$stopped" ]]; then
    failed+=("$name")
    continue
  fi
  if [[ "$present" != *" $name "* ]]; then
    echo "skip $name  (not in Infisical $infisical_env:$vault_path)"
    missing+=("$name")
    continue
  fi
  if ! infisical_read value "$name" "$infisical_env" "$vault_path"; then
    echo "error $name  (Infisical $infisical_env:$vault_path: $infisical_error)"
    failed+=("$name")
    continue
  fi
  if [[ -z "$value" ]]; then
    unset value
    echo "skip $name  (empty in Infisical $infisical_env:$vault_path; SSM left unchanged)"
    missing+=("$name")
    continue
  fi
  # write_stdin feeds the variable through a builtin printf into the command's stdin: the value is
  # in no argv and no environment. --value file:///dev/stdin makes the CLI read the parameter from it.
  if ! write_stdin value aws ssm put-parameter "${aws_target[@]}" --name "$prefix$name" \
    --type SecureString --overwrite "${put_extra[@]}" --value file:///dev/stdin; then
    unset value
    kind="$(aws_error_kind "$run_error")"
    unset run_error
    echo "fail $name  ($kind; nothing changed for this name)"
    failed+=("$name")
    if [[ "$kind" == "auth" ]]; then
      echo "Not signed in to AWS: run 'aws sso login --profile $aws_profile', then run this again. Stopping." >&2
      stopped=1
    fi
    continue
  fi
  unset value run_error
  echo "set  $name  ->  ssm $prefix$name"
  set_names+=("$name")
done

echo "done: ${#set_names[@]} set, ${#missing[@]} missing in Infisical $infisical_env:$vault_path," \
  "${#failed[@]} failed (ssm $prefix, $aws_region)"
for name in ${set_names[@]+"${set_names[@]}"}; do echo "  set      $name"; done
for name in ${missing[@]+"${missing[@]}"}; do echo "  missing  $name"; done
for name in ${failed[@]+"${failed[@]}"}; do echo "  failed   $name"; done
# Non-zero when any name failed, so a refused secret is never mistaken for a clean sync.
[[ ${#failed[@]} -eq 0 ]] || exit 1
