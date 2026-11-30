# Contributing

This is the Academorix monorepo: apps in `apps/`, product and generic packages in `packages/`,
the Encore backend in `services/`, scripts in `tools/` and `ci/`. Humans and agents follow the same
rules. Start with these entry points and read them before changing anything:

- [`README.md`](README.md) and `cbc6fc6270:docs/history/REMAINING-TASKS.md`: what the product is and
  what is still open.
- [`AGENTS.md`](AGENTS.md): the rules every change follows (hooks from `@academorix/api/react`,
  sport-agnostic wording, money in minor units, tenant and scope from the session, PII table).
- [`apps/academorix/docs/src/internal/standards/ui.md`](apps/academorix/docs/src/internal/standards/ui.md): mandatory before building or changing any screen,
  email or PDF.
- [`apps/academorix/docs/src/internal/standards/repository-preset.md`](apps/academorix/docs/src/internal/standards/repository-preset.md): the repository
  standard (root layout, catalogs, hooks) before adding a root file, a config, a package or a
  dependency.

## Branches and commits

1. Work on your own branch. The lanes name branches `type/slug-YYYY-MM-DD` (for example
   `chore/repo-tidy-2026-11-17`, `feat/billing-day1-2026-11-14`); this is a convention, no tool
   checks it. Never commit to `main`.
2. Use conventional commits (`.commitlintrc.yaml`, checked by the commit-msg hook): a header of
   the form `type(scope): subject`, at most 100 characters, and a subject that is not in sentence,
   start, pascal or upper case (so a subject that opens with a name such as `AGENTS.md` is
   refused: begin it with a lowercase word). Types: feat, fix, docs, refactor, perf, test, build,
   ci, chore, revert.
3. Stage explicit paths (`git add <path>`), never `git add -A` or `git add .`: several sessions may
   share a working tree.
4. Never force-push and never push to `main` (`AGENTS.md` rule 9). Do not skip hooks (`--no-verify`);
   bypass a hook once with `LEFTHOOK=0` only on the owner's word (`lefthook.yml`).
5. Secret values never go in a file, a log or a message. Name the secret, never its value
   (`AGENTS.md` rule 8, `apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md`).

## Hooks

`pnpm install` runs `lefthook install` (the `prepare` script). Hooks are defined in `lefthook.yml`
and never rewrite files:

- pre-commit: oxfmt (format check), oxlint, gitleaks on the staged files.
- commit-msg: commitlint.

Nothing heavy runs from a hook. Typecheck, tests and the gate run on the testbed and in CI.

Only lefthook installs git hooks. No docs tool (Mintlify `mint`, Sanity, ...) and no other package
script writes into `.git/hooks` or sets `core.hooksPath`. Every worktree of a clone shares one hooks
folder, and each lefthook hook bakes in the lefthook binary of the checkout it was installed from;
when that checkout is removed and no `lefthook` is on PATH, the hook falls back to `mint run`, which
on a Mac with the Mintlify CLI refuses the push (ACA-2147). So:

- `pnpm academorix hooks check` warns about a hook that would not run lefthook (a dead lefthook path, a
  foreign `pre-push`, `core.hooksPath` set); `--strict` exits 1.
- `pnpm academorix hooks install` (also run by `pnpm install`) reinstalls the hooks and moves aside, as
  `<hook>.stale-<date>`, a lefthook hook that `lefthook.yml` no longer declares and whose lefthook
  is gone (an old `pre-push`).

## Verify

- `pnpm verify` checks every workspace: the catalog check, the format check, the migrations check, then lint,
  typecheck, test and build through turbo.
- `pnpm --filter <package> typecheck` is the quick check of the one package you touched, for
  example `pnpm --filter @academorix/mobile typecheck`.
- `pnpm format` formats; `pnpm academorix check format` and `pnpm lint` check.

On the build box, full test suites, browser and end-to-end tests, `pnpm verify` and reviews run
once, at the end of a workflow, by the `check` lane (`lane check-request <your-lane>`, then wait
for PASS or BLOCK). While you work, run only light things: reading, editing, git, lint, format and
the quick typecheck above. A heavy job you must run on the box goes through `box-heavy -- <command>`.

## CI and merging

`AGENTS.md` rule 9 is the repository policy: agents may commit, push their branch and open pull
requests; merges follow the risk policy there (normal risk after an independent review and green
CI tests; high risk also needs the `ready-to-merge` label). `apps/academorix/docs/src/internal/runbooks/ci.md` describes the
pipeline. Nothing on GitHub enforces the gates on the current plan, so never merge unless both
"verify" and "encore tests" are green on the pull request's latest commit. Production deploys
only after the owner's `/approve`; agents never comment `/approve` or `/deny`.

On the build box the box rules (`/work/worktrees/CLAUDE.md`) are narrower: CI and GitHub belong to
the build lane, so a lane never starts, re-runs or cancels a workflow run (`gh workflow run`,
`gh run rerun`), commits on its own branch in its own worktree, and pushes to the hub
(`git push /work/git/academorix.git <branch>`) only when the owner or the build lane asks.

Each pull request follows `.github/pull_request_template.md` (what and why, verify, console
checklist when a screen changed, delegated work).

## Layout

The root holds configuration and docs only. A root entry that is not part of the neutral
repository template is declared in `package.json` `stackra.layout.allow` with the reason. Every
dependency version lives in `pnpm-workspace.yaml` (`pnpm academorix check catalog`). Tools are pinned in
`mise.toml`.

## Formatting and spelling

- oxfmt formats TypeScript, JavaScript, JSON and CSS (`.oxfmtrc.jsonc`; it ignores Markdown, YAML and
  generated files); lefthook checks the staged files and CI checks the rest.
- Spelling is British English with US English accepted (`cspell.config.yaml`); add a project word
  there, never inline.

## Conduct

Report unacceptable behaviour privately to a maintainer, through the channel in `SECURITY.md`
(GitHub's private vulnerability reporting; it names no email address).
