---
description: "Paid EAS build via pnpm mobile:build (asks for confirmation; costs money). Owner approves every run."
agent: coordinator
---

Mobile build: platform **$1** (ios | android | all, default all), profile **$2** (default production).
Extra: $ARGUMENTS

**Every EAS build costs money.** Never loop, never retry automatically, never run `eas build` directly
(the guard plugin blocks it from the repo root). The only path is `pnpm mobile:build`, which builds from a
fresh `origin/main` worktree and asks for confirmation.

1. Show what would ship: !`git fetch -q origin && git log -1 --format='%h %s (%cr)' origin/main`
2. Recent builds (read-only, via the `expo` MCP `build_list`, or ask the owner): is there already a
   build for this commit? If yes, say so and stop.
3. Ask the owner, in one line, to approve: platform, profile, commit sha, "costs money". Wait for an
   explicit yes in chat. A yes for an earlier build does not carry over.
4. On yes: `pnpm mobile:build $1 $2`. The script asks its own confirmation; that prompt is the owner's to
   answer (OpenCode asks you for the shell permission first).
5. Report: build id/URL from the output, commit, and the next step (TestFlight / Play internal is
   `pnpm mobile:submit`, also owner-approved).
