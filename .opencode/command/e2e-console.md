---
description: "Console Playwright e2e on ci-box (never the Mac) via @e2e-runner: run, classify failures, fix with at most 2 attempts"
agent: coordinator
---

Console e2e for **$1** (spec or folder under `tests/e2e/console/`; default the whole console project) in
checkout **$2** (default: this worktree). Extra: $ARGUMENTS

1. Boxes: !`~/.local/bin/ci-box status 2>&1 | tail -n 6`
2. Announce in Slack #claude-coord (C0C9WPEK0TX): `opencode starting console e2e on ci-box, ~20 min`.
3. Delegate to `@e2e-runner`: suite console, spec `$1`, checkout `$2`, command
   `pnpm --filter @academorix/e2e exec playwright test --project=console $1`. Fix loop per its rules.
4. Verify its report against the ci-box output it quotes (counts must come from the run, not memory).
5. Post `opencode done console e2e: <pass>/<fail>` in #claude-coord. Report ≤ 10 lines.
