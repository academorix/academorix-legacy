---
description: "Implement one REMAINING-TASKS.md row end to end via one builder subagent: worktree, brief, build, typecheck/lint, draft PR"
agent: coordinator
---

Implement row **$1** of `REMAINING-TASKS.md`. Extra notes from the caller: $ARGUMENTS

1. **Find the row.** `grep -n "^| *$1 \|\b$1\b" REMAINING-TASKS.md` and read its section. Check the
   Linear issue whose title starts with `$1` (linear MCP) and any open PR/branch for it:
   `gh pr list --repo figentra/academorix --search "$1" --state all`. If a draft PR exists, finish that
   branch instead of starting over. If the row is owner-only (`owner: you` / 3rd party), stop and
   report it instead.
2. **Overview** (one table): scope, files/areas, expected PR, risks (tenancy, money, medical,
   migrations, i18n), owner needs. Then continue.
3. **Worktree from fresh main:**
   `git fetch origin main && git worktree add -b bl/$1 .claude/worktrees/bl-$1 origin/main` and the
   `BASE_OK` check (`git -C .claude/worktrees/bl-$1 merge-base --is-ancestor origin/main HEAD && echo BASE_OK`).
   Install deps with `/Users/akouta/Projects/academorix/.agents/bin/worktree-deps.sh` if present,
   else `pnpm install --ignore-scripts` (the licensed HeroUI links come from worktree-deps).
4. **Brief** the right subagent — one per issue (the coordinator may run up to 5 rows in parallel, each in its own worktree):
   `services/**` → @service-builder; `apps/console/**` → @console-builder; `apps/mobile/**` →
   @mobile-builder; tests only → @test-engineer. A row spanning backend + UI is two sequential briefs
   (backend first). The brief has: Goal (the row text), the worktree path, Read first (relevant
   `.opencode/rules/*.md`, `docs/standards/ui.md` for UI, ADRs named by the row), Files you may touch,
   Files you must not touch, verify commands, and any owner decision **quoted verbatim** with source.
5. **Check the work yourself:** `git -C <wt> diff --stat origin/main`, scope vs the brief, rules
   (tenancy, secrets, i18n en/ar/ru, money minor units). UI → @platform-reviewer; fix BLOCKs (max 2 rounds).
6. **Verify:** typecheck + lint per touched package via heavy.sh. Tests are written now and run later
   on ci-box (`/ci-test`) unless the caller asked for a test run.
7. **Commit and draft PR:** stage explicit paths only (never the never-stage list), commit message
   `feat(<area>): <row id> <summary>` + trailer
   `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; `git push --no-verify -u origin bl/$1`
   (asks); `gh pr create --draft` with the row id in the title, what changed, checks run, what was not
   run and why, ending with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
8. **Linear:** move the `$1` issue to In Progress / In Review (never backwards) and attach the PR.
9. Report: PR URL, files, checks, open items, owner items.
