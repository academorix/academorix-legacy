# tools/box

Scripts installed on the build box (box 1) and its worktree rules.

- Git hooks: every worktree of the shared hub (`/work/git/academorix.git`) shares the hub's hooks folder, so `pnpm install` (`prepare` -> `tools/scripts/git-hooks.mjs install`) skips `lefthook install` there, and anywhere `ACADEMORIX_SKIP_HOOK_INSTALL=1` is set; re-syncing the hub hooks is a deliberate `lefthook install` from one chosen worktree (ACA-2864).
