#!/usr/bin/env bash
# CI only: diff and deploy stacks one by one, in the order given, and report every result.
# One stack's failure doesn't stop the others (a broken status page must not hold back a security
# fix); the script exits non-zero at the end if any failed.
#
#   infra/stacks/academorix/platform/scripts/deploy-stacks.sh StackA StackB -- <cdk context args>
set -uo pipefail
stacks=()
while [ $# -gt 0 ] && [ "$1" != "--" ]; do stacks+=("$1"); shift; done
[ "${1:-}" = "--" ] && shift
[ "${#stacks[@]}" -gt 0 ] || { echo "usage: deploy-stacks.sh <stack>... -- <cdk args>" >&2; exit 2; }
pkg="${PKG:-@academorix/infra-platform}"
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
failed=()
echo "### infra-platform deploy" >> "$summary"
for s in "${stacks[@]}"; do
  echo "::group::$s"
  pnpm --filter "$pkg" exec cdk diff "$s" --exclusively --no-change-set "$@" || true
  if pnpm --filter "$pkg" exec cdk deploy "$s" --exclusively --require-approval never "$@"; then
    echo "- $s: deployed" >> "$summary"
  else
    failed+=("$s")
    echo "::error::$s failed to deploy"
    echo "- **$s: FAILED**" >> "$summary"
  fi
  echo "::endgroup::"
done
if [ "${#failed[@]}" -gt 0 ]; then
  echo "::error::failed stacks: ${failed[*]}"
  exit 1
fi
