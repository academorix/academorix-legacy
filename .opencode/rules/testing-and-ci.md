# Testing and CI

> **Owner rule (2026-10-21): ALL testing and CI runs on the EC2 ci-box, never on the Mac.** That covers tests, `pnpm verify`, typecheck, lint, builds, `heavy.sh`, vitest, tsc, turbo, `encore test`, Playwright and `act`. The guard plugin (`.opencode/plugins/guard`) rewrites them to `~/.local/bin/ci-box run …` automatically. `encore run` (a dev server) is **denied** on the Mac. On the Mac, builders only edit, use git and gh, and install dependencies. Older text that says "via heavy.sh" still works, because the guard redirects it.


Source: docs/HANDOVER.md §5.1–5.3, `docs/TESTING.md`, memory `reference-ci-box-ec2`,
`reference-local-ci-act`, `feedback-batch-overview` (heavy-run coordination).

## On the Mac (10 cores, 16 GB, shared by several sessions)
- **Never** run `encore test`, Playwright/API e2e or `act` on the Mac.
- Typecheck and lint one package at a time through the 2-slot lock:
  `/Users/akouta/Projects/academorix/.agents/bin/heavy.sh pnpm --filter <pkg> typecheck|lint`
  (it caps Node at 3 GB). Never root `turbo typecheck`.
- iOS simulator, Maestro, Remotion, Tauri builds: wrap in
  `~/.local/bin/exclusive.sh "<session> <what>" <cmd…>` (machine-wide lock; `--status`).
- Implementation agents run install, typecheck and lint only. Tests are written, then run on ci-box.

## Heavy tests: `ci-box` (4 EC2 boxes, c7i.2xlarge, eu-west-1 + eu-central-1)
- `ci-box status` — state, lock holder, load of each box.
- `ci-box run "<session> <what>" <project-dir> "<command>"` — picks a free box, rsyncs the dir (never
  node_modules, worktrees, `.agents`, `.env*`, `*.secrets.local.cue`, `.mcp.json`), installs deps,
  loads `~/.ci-env`, runs under the box lock. Name the synced dir uniquely — other sessions use
  `~/academorix` on the boxes too.
- `ci-box -b N ssh|ip|sync <dir>` for one box. **`ci-box put-env` is owner-run only.**
- **SSH is ci-box's job.** It starts the box, finds its IP and connects with `~/.ssh/academorix-ci.pem`
  by itself. Agents never `ssh`/`scp` by hand and never ask the owner about SSH access or keys; if
  `ci-box run` fails to connect, report its error line.
- The guard plugin rewrites `encore test`, `playwright test`, `pnpm e2e*` and `act` typed on the Mac
  into `ci-box run "opencode <what>" <repo> "<command>"`, and wraps simulator / Maestro / Remotion
  commands in `exclusive.sh`.
- Boxes self-stop after 60 idle minutes; `ci-box run` starts them again (a start takes a minute or two
  — that is not a failure).
- Before a heavy run post `"<session> starting <what>, ~<min>"` in Slack #claude-coord
  (C0C9WPEK0TX) and again when done.

Typical commands (on a box): `pnpm --filter @academorix/backend test -- <service>` (encore test),
`bash tools/scripts/api-e2e.sh`, `pnpm --filter @academorix/e2e exec playwright test <spec>`,
`act -j <job>` (secrets only at run time via `infisical run`, owner-side).

## GitHub Actions: disabled on purpose
All 7 workflows are disabled until local `act` is ≥ 95% green. Re-enable only then, one by one:
`gh workflow enable <id> --repo figentra/academorix` (ids in HANDOVER §5.3). Asks first.

## Test rules
- Select by role/accessible name, then `data-testid`; no fixed sleeps.
- Credentials from env (`DEMO_PASSWORD`), never literals; sentinels `sentinel-<topic>-<hex>-never-printed`.
- Report pass/fail/flaky over three runs; a test that finds a product bug reports it, it doesn't fix it.
