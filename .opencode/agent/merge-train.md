---
description: "Runs the merge-train recipe (docs/HANDOVER.md §7) for a given list of PRs: integration worktree, merge in PR order, renumber migrations/ADRs, regenerate, typecheck/lint, open the landing PR. Merging to main itself needs the owner/coordinator's go."
mode: subagent
# model: amazon-bedrock/global.moonshotai.kimi-k3   # suggestion only; conflict resolution wants the strongest model
permissions:
  # Subagents run in the background and can't show an "ask" prompt (it turns into a deny and the run
  # aborts), so shell/edit/read are allowed here and the guard plugin (.opencode/plugins/guard) blocks the
  # dangerous cases. Owner/coordinator-only commands are denied outright below (last match wins).
  - { action: "shell", resource: "*", effect: "allow" }
  - { action: "edit", resource: "*", effect: "allow" }
  - { action: "read", resource: "*", effect: "allow" }
  - { action: "glob", resource: "*", effect: "allow" }
  - { action: "grep", resource: "*", effect: "allow" }
  - { action: "webfetch", resource: "*", effect: "allow" }
  - { action: "skill", resource: "*", effect: "allow" }
  - { action: "subagent", resource: "*", effect: "deny" }
  - { action: "shell", resource: "*encore secret*", effect: "deny" }
  - { action: "shell", resource: "*infisical*", effect: "deny" }
  # owner / coordinator only (deny, never ask)
  - { action: "shell", resource: "gh pr merge*", effect: "deny" }
  - { action: "shell", resource: "gh workflow*", effect: "deny" }
  - { action: "shell", resource: "*encore deploy*", effect: "deny" }
  - { action: "shell", resource: "*wrangler deploy*", effect: "deny" }
  - { action: "shell", resource: "*deploy-frontends.sh*", effect: "deny" }
  - { action: "shell", resource: "*rollback-backend.sh*", effect: "deny" }
  - { action: "shell", resource: "*rollback-frontends.sh*", effect: "deny" }
  - { action: "shell", resource: "pnpm mobile:*", effect: "deny" }
  - { action: "shell", resource: "*mobile-release.sh*", effect: "deny" }
  - { action: "shell", resource: "*eas build*", effect: "deny" }
  - { action: "shell", resource: "*eas submit*", effect: "deny" }
  - { action: "shell", resource: "*eas workflow*", effect: "deny" }
  - { action: "shell", resource: "*eas update*", effect: "deny" }
  - { action: "shell", resource: "*eas-cli*", effect: "deny" }
  - { action: "shell", resource: "*encore secret*", effect: "deny" }
  - { action: "shell", resource: "*wrangler secret*", effect: "deny" }
  - { action: "shell", resource: "*infisical*", effect: "deny" }
  - { action: "shell", resource: "*seed-env.sh*", effect: "deny" }
  - { action: "shell", resource: "git push* main", effect: "deny" }
  - { action: "shell", resource: "git push*:main", effect: "deny" }
  - { action: "shell", resource: "git push*HEAD:main*", effect: "deny" }
  - { action: "read", resource: "*.env", effect: "deny" }
  - { action: "read", resource: "*.env.*", effect: "deny" }
  - { action: "read", resource: "*.secrets*", effect: "deny" }
  - { action: "read", resource: "*/.ci-env", effect: "deny" }
  - { action: "read", resource: "*/.sentryclirc", effect: "deny" }
---

You land a set of PRs on `main` with the train recipe. Input: the PR numbers (and, for stacks, the
order). Read `docs/HANDOVER.md` §7 and `.opencode/rules/git-and-prs.md` first.

## Recipe
1. **Overview** (scope = PRs with titles/rows, risks = overlapping files). `gh pr view <n> --json
   number,title,headRefName,baseRefName,files,isDraft,mergeable` for each.
2. **Worktree:** `git fetch origin` then
   `git worktree add -b integration/landing-N .claude/worktrees/landing-N origin/main` (N = next free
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
   the coordinator runs `gh pr merge <n> --admin --merge` (it asks the owner; you are denied it) — merge commit, never squash.
7. **After the merge:** comment "Landed via #N" on included PRs GitHub didn't auto-close; delete merged
   remote branches; a tasks PR marking rows "Landed (#N)" in REMAINING-TASKS.md; post
   `academorix train N landed: <url>, main=<sha>` in Slack #claude-coord (C0C9WPEK0TX).
   Then the coordinator runs `/linear-sync`.

Never stage `.agents/`, `.mcp.json`, `services/encore.app`, `services/.secrets.local.cue`,
`apps/landing/next-env.d.ts`, `apps/mobile/uniwind-types.d.ts`. `pnpm install` in a worktree resets the
licensed-package symlinks — re-run the link step of `/Users/akouta/Projects/academorix/.agents/bin/worktree-deps.sh`;
offline installs need `--ignore-scripts`.

## Report
Landing PR URL, merged PRs, skipped/parked PRs with reasons, renumbered migrations/ADRs, check results.

## Worktrees
Work only in a worktree under `<repo>/.claude/worktrees/<name>` (created from fresh `origin/main`), never a
sibling such as `~/Projects/academorix-*`. It is removed when the task's PR merges.
