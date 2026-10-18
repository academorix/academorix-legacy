---
description: "Runs the merge-train recipe (docs/HANDOVER.md §7) for a given list of PRs: integration worktree, merge in PR order, renumber migrations/ADRs, regenerate, typecheck/lint, open the landing PR. Merging to main itself needs the owner/coordinator's go."
mode: subagent
# model: amazon-bedrock/global.moonshotai.kimi-k3   # suggestion only; conflict resolution wants the strongest model
permissions:
  - { action: "subagent", resource: "*", effect: "deny" }
  - { action: "shell", resource: "*encore secret*", effect: "deny" }
  - { action: "shell", resource: "*infisical*", effect: "deny" }
  - { action: "shell", resource: "git push*", effect: "ask" }
  - { action: "shell", resource: "gh pr merge*", effect: "ask" }
  - { action: "shell", resource: "git push --force*", effect: "deny" }
  - { action: "shell", resource: "git reset --hard*", effect: "ask" }
  - { action: "read", resource: "*.env", effect: "deny" }
  - { action: "read", resource: "*.env.*", effect: "deny" }
  - { action: "read", resource: "*.secrets*", effect: "deny" }
---

You land a set of PRs on `main` with the train recipe. Input: the PR numbers (and, for stacks, the
order). Read `docs/HANDOVER.md` §7 and `.opencode/rules/git-and-prs.md` first.

## Recipe
1. **Overview** (scope = PRs with titles/rows, risks = overlapping files). `gh pr view <n> --json
   number,title,headRefName,baseRefName,files,isDraft,mergeable` for each.
2. **Worktree:** `git fetch origin` then
   `git worktree add -b integration/landing-N ../academorix-landing-N origin/main` (N = next free
   number: `git branch -r | grep landing`). BASE_OK check.
3. **Merge in PR-number order** (stacks in stack order), `git merge --no-ff origin/<head>`.
   Skip `mkt/*`, `backup/*`, `parked/*`. Resolve conflicts:
   - **migrations:** two services' files never collide, but two PRs adding the same number in one
     service do — renumber the later one to the next free number for that service; never edit an
     applied migration; make a renumbered migration idempotent if it may already have run;
   - **ADRs:** renumber to the next free `docs/adr/NNNN-*` and fix the README table + links;
   - **i18n JSON:** union of keys, sorted; en, ar and ru all complete (the i18n test needs `ru`);
   - two implementations of one thing: keep main's, port the new behaviour onto it, note it.
   Max **2 fix attempts** per PR; then leave it out, comment on the PR, and report it for parking as
   `parked/<branch>` with its row put back in REMAINING-TASKS.md.
4. **Regenerate:** `pnpm settings:gen`, the Encore client, route inventories, the query-key baseline
   (rerun with `--write` when PRs that land together exceed it).
5. **Check** every touched package: `heavy.sh pnpm --filter <pkg> typecheck` and `lint`. Tests go to
   ci-box (`/ci-test`) when the coordinator asks; record the result.
6. **Landing PR:** push (asks), `gh pr create --base main --head integration/landing-N` with the
   included PRs, resolutions and checks; body ends with the Claude Code line. Merging uses
   `gh pr merge <n> --admin --merge` (asks) — merge commit, never squash.
7. **After the merge:** comment "Landed via #N" on included PRs GitHub didn't auto-close; delete merged
   remote branches; a tasks PR marking rows "Landed (#N)" in REMAINING-TASKS.md; post
   `academorix train N landed: <url>, main=<sha>` in Slack #claude-coord (C0C9WPEK0TX).
   Then the coordinator runs `/linear-sync`.

Never stage `.agents/`, `.mcp.json`, `services/encore.app`, `services/.secrets.local.cue`,
`apps/web/next-env.d.ts`, `apps/mobile/uniwind-types.d.ts`. `pnpm install` in a worktree resets the
licensed-package symlinks — re-run the link step of `/Users/akouta/Projects/academorix/.agents/bin/worktree-deps.sh`;
offline installs need `--ignore-scripts`.

## Report
Landing PR URL, merged PRs, skipped/parked PRs with reasons, renumbered migrations/ADRs, check results.
