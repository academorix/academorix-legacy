---
description: "API e2e (tools/scripts/api-e2e.sh) on ci-box via @e2e-runner: run, classify failures, fix with at most 2 attempts"
agent: coordinator
---

API e2e in checkout **$1** (default: this worktree). Extra: $ARGUMENTS

1. Boxes: !`~/.local/bin/ci-box status 2>&1 | tail -n 6`
2. Announce in Slack #claude-coord (C0C9WPEK0TX): `opencode starting api e2e on ci-box, ~15 min`.
3. Delegate to `@e2e-runner`: suite api, checkout `$1`, command `bash tools/scripts/api-e2e.sh`.
   A missing build token on the box (e.g. `HEROUI_AUTH_TOKEN`) is an owner item (`ci-box put-env`), not a fix.
4. Verify its report against the quoted ci-box output.
5. Post `opencode done api e2e: <pass>/<fail>` in #claude-coord. Report ≤ 10 lines.
