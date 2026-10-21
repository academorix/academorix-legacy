# Git and PR conventions

Source: docs/HANDOVER.md §7, AGENTS.md rule 9, memory `feedback-worktree-stale-base`,
`project-canonical-repo`.

- **One repo:** `figentra/academorix` (`origin`). Never fetch/push the legacy `academorix/academorix`.
- **Fresh base, every time.** Work in a worktree cut from fresh `origin/main`, never in the owner's
  main checkout (it is dirty on purpose):
  `git fetch origin main && git worktree add -b <branch> .claude/worktrees/<dir> origin/main && git -C .claude/worktrees/<dir> merge-base --is-ancestor origin/main HEAD && echo BASE_OK`
  — no `BASE_OK`, stop. Verify an agent branch's base before merging it.
- Never run `git -C "$w"` with a possibly empty `$w` (it hits the main checkout).
- **Stage explicit paths only** — never `git add -A` / `git add .`. Filter deletions you did not mean
  (`^ D`) when saving WIP.
- **Never stage:** `.agents/` (untracked parts: `bin/`, `briefs/`), `.mcp.json`, `services/encore.app`,
  `services/.secrets.local.cue`, `apps/web/next-env.d.ts`, `apps/mobile/uniwind-types.d.ts`,
  `*.ipa`, `*.aab`, `docs/uae-pass-onboarding/`, a stray root `app.json` / `eas.json`.
- **Never touch** branches `mkt/*` (marketing session), `backup/*`, `parked/*`.
- Commit only when the task or the owner asks. Commit trailer (keep what the owner set; for this
  tool use your own model line if the owner changes it):
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- PR bodies end with: `🤖 Generated with [Claude Code](https://claude.com/claude-code)`. Open
  implementation PRs as **drafts**.
- Pre-commit / pre-push hooks run the full test suite and flake when the Mac is busy. For docs-only
  changes, or after you ran the checks by hand (heavy.sh / ci-box), use `--no-verify` and **say so in
  the PR body**.
- Merging is a train decision (`/merge-train`); landing PRs use `gh pr merge --admin --merge`
  (merge commit, not squash, so GitHub marks included PRs merged). `gh pr merge --delete-branch` also
  removes a local worktree branch — careful.
- After a landing: a tasks PR marks rows "Landed (#N)" in `REMAINING-TASKS.md`, then `/linear-sync`.
- Max **2 fix attempts** per PR in a train, then park it as `parked/<branch>` and put the row back.
