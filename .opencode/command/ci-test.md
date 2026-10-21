---
description: "Run a test suite on the EC2 ci-box (never on the Mac): backend encore test, API e2e, console e2e, act"
agent: coordinator
---

Run suite **$1** on ci-box for the checkout/worktree **$2** (default: the current directory).
Extra: $ARGUMENTS

Never run these on the Mac. Read `.opencode/rules/testing-and-ci.md` if unsure.

1. Boxes: !`~/.local/bin/ci-box status 2>&1 | tail -n 12`
   A stopped box is fine — `ci-box run` starts it (1–2 min). All boxes locked → wait or report.
2. Announce in Slack #claude-coord (C0C9WPEK0TX): `<session> starting <suite> on ci-box, ~<min>`.
3. Pick the command:
   | suite | command on the box |
   | --- | --- |
   | `backend` / `backend:<service>` | `pnpm --filter @academorix/backend test` (append `-- <service>` to narrow) |
   | `api-e2e` | `bash tools/scripts/api-e2e.sh` |
   | `console-e2e[:<spec>]` | `pnpm --filter @academorix/e2e exec playwright test <spec or console/>` |
   | `act:<job>` | `act -j <job>` |
   | `verify` | `pnpm verify` |
   Check `package.json` scripts and `docs/TESTING.md` if a name changed.
4. Run: `~/.local/bin/ci-box run "<session> <suite>" <dir> "<command>"`. Use a unique dir name (other
   sessions sync `~/academorix` too). Never `ci-box put-env` (owner-only). If the HeroUI Pro installer
   fails for a missing `HEROUI_AUTH_TOKEN` on a box, that's an owner item (`put-env`), not a code fix.
5. Post `<session> done <suite>: <pass>/<fail>` in #claude-coord.
6. Report: pass / fail / skipped / flaky counts, the first failing tests with file:line and the error
   head, and whether failures look like product bugs, test drift, or environment (box, seed, token).
   Flaky = fails once, passes on rerun; rerun failures once before calling them real.
