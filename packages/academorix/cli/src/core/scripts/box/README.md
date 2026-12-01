# packages/academorix/cli/src/core/scripts/box

Scripts installed on the build box (box 1) and its worktree rules.

- Git hooks: every worktree of the shared hub (`/work/git/academorix.git`) shares the hub's hooks folder, and two paths could re-point it at one worktree (ACA-2864):
  - `pnpm install` (`prepare` -> `packages/academorix/cli/src/core/scripts/hooks/git-hooks.script.mjs install`) skips `lefthook install` there, and anywhere `ACADEMORIX_SKIP_HOOK_INSTALL=1` is set; lefthook's own postinstall is denied (`allowBuilds`).
  - every hook calls `lefthook run`, which re-installs the hooks when the committing worktree's `lefthook.yml` changed. `lefthook.yml` sets `no_auto_install: true` for branches that carry it; for branches on an older `lefthook.yml`, run `node packages/academorix/cli/src/core/scripts/hooks/git-hooks.script.mjs guard-hub` once from any hub worktree so the hub's hooks call `lefthook run --no-auto-install`. `pnpm hooks:check` in a hub worktree warns while a hook is unguarded.
  - re-syncing the hub hooks is deliberate: `lefthook install` from one chosen worktree, then `guard-hub` again.
- `nightly-encore-shard.sh`: runs one shard of the nightly full backend suite with the ACA-2934 subscriber guard in fail mode and copies the shard's offender list to the run's OUT folder. `/usr/local/bin/box-nightly-suite` calls it per shard (see `apps/academorix/docs/src/internal/runbooks/ci.md` section 8b for the owner's one-line change).
