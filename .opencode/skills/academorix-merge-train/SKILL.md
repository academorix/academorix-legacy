---
name: Academorix merge train
description: Use when landing several PRs together on main (integration/landing-N) — the HANDOVER §7 recipe with renumbering and regeneration steps.
---
The recipe is `docs/HANDOVER.md` §7; the agent is `.opencode/agent/merge-train.md`; the command is
`/merge-train`. Read all three; this skill is the checklist.

- [ ] Fresh worktree `integration/landing-N` from `origin/main` (`git fetch` first; check the base sha).
- [ ] Merge PRs in PR-number order. Skip `mkt/*`, `backup/*`, `parked/*`.
- [ ] Renumber colliding migrations (next free per service) and ADRs.
- [ ] i18n: union en/ar/ru (skill `academorix-i18n`); the i18n test needs `ru`.
- [ ] Regenerate: `pnpm settings:gen`, the Encore client, route inventories, query-key baseline.
- [ ] Typecheck/lint each touched package via `/Users/akouta/Projects/academorix/.agents/bin/heavy.sh`.
- [ ] `encore test` + API e2e on ci-box **before** landing (`/ci-test`, `/e2e-api`).
- [ ] Never stage the never-stage list (guard plugin enforces it). Stage explicit paths.
- [ ] Landing PR → `gh pr merge --admin --merge` (asks) → tasks PR marks rows "Landed (#N)" in REMAINING-TASKS.md.
- [ ] Post `academorix train X landed: <url>, main=<sha>` in #claude-coord, then `/linear-sync`.
