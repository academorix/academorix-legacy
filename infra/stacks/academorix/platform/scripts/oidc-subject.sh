#!/usr/bin/env bash
# CI only: print this job's GitHub OIDC claims that the AWS trust policies match (sub,
# job_workflow_ref, ref, environment, event). Diagnostic for "Not authorized to perform
# sts:AssumeRoleWithWebIdentity". The token itself is never printed; these claims are not secret.
set -euo pipefail
[ -n "${ACTIONS_ID_TOKEN_REQUEST_URL:-}" ] || { echo "no OIDC token in this job (id-token: write missing?)"; exit 0; }
token="$(curl -sS -H "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
  "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=sts.amazonaws.com" | jq -r .value)"
payload="$(cut -d. -f2 <<<"$token" | tr '_-' '/+')"
while [ $(( ${#payload} % 4 )) -ne 0 ]; do payload="$payload="; done
base64 -d <<<"$payload" | jq '{sub, job_workflow_ref, ref, environment, event_name}'
