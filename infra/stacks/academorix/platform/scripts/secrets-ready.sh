#!/usr/bin/env bash
# Prints "true" when every named Secrets Manager entry has been filled by the owner, else "false"
# (ADR 0044 §10). An owner-filled entry is created by CloudFormation with a random placeholder
# (version 1); the owner's value is a second version. Reads METADATA only (version ids), never a
# value. An entry that doesn't exist yet (first deploy) is "not filled". Any other error fails the
# script, so a transient API problem can never switch a running service off.
#
#   scripts/secrets-ready.sh <region> <secret-name>...
set -euo pipefail
region="${1:?usage: secrets-ready.sh <region> <secret-name>...}"; shift
for id in "$@"; do
  if ! out="$(aws secretsmanager list-secret-version-ids --region "$region" --secret-id "$id" \
    --include-deprecated --query 'length(Versions)' --output text 2>&1)"; then
    if grep -q ResourceNotFoundException <<<"$out"; then echo false; exit 0; fi
    echo "::error::secrets-ready: $id: $out" >&2; exit 1
  fi
  [ "$out" -ge 2 ] || { echo false; exit 0; }
done
echo true
