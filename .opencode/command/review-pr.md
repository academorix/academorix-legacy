---
description: "Review PR <n>: @platform-reviewer (PASS/BLOCK), then @e2e-runner on ci-box for the touched suites"
agent: coordinator
---

Review PR **#$1**. Extra: $ARGUMENTS

1. Facts: !`gh pr view $1 --repo figentra/academorix --json number,title,headRefName,baseRefName,files,mergeable --jq '{number,title,head:.headRefName,base:.baseRefName,mergeable,files:[.files[].path]}' 2>&1 | head -c 4000`
2. `@platform-reviewer`: review `gh pr diff $1` against AGENTS.md, `docs/standards/ui.md`, spec 051 and
   `.opencode/rules/`. PASS or BLOCK with findings (file:line).
3. If BLOCK: stop and report the findings (the matching builder fixes them on the PR branch in a
   separate step). If PASS: check the branch out in its own worktree from the PR head
   (`git fetch origin <head> && git worktree add .claude/worktrees/pr-$1 FETCH_HEAD`; remove it when done).
4. `@e2e-runner` on that worktree: the suites the files touch — `services/**` → backend (+ API e2e if an
   endpoint changed), `apps/console/**` → console e2e for the touched area, `tests/e2e/**` → those specs.
   Mobile-only PRs: say so; simulator QA is `/sim-qa`.
5. Report ≤ 12 lines: review verdict, test counts (quoted), what's red, and whether it's ready for the
   next merge train. Never merge from this command.
