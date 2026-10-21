---
description: "Land a set of PRs on main with the HANDOVER §7 train recipe (delegates to the merge-train subagent)"
agent: coordinator
---

Run a merge train for: **$ARGUMENTS** (PR numbers, ranges like `600-612`, or a branch glob such as
`bl/settings-*`).

1. Resolve the list: `gh pr list --repo figentra/academorix --state open --limit 200 --json
   number,title,headRefName,isDraft` and filter to the arguments. Drop anything on `mkt/*`,
   `backup/*`, `parked/*`. For v1.1 trains include only rows in Linear project **v1.1**; v1.2 / Later
   drafts wait (HANDOVER §4).
2. **Batch overview** (scope with PR numbers and rows, expected landing PR, resources: 1 subagent +
   heavy.sh, time, risks: overlapping files/migrations/ADRs/i18n, owner needs). Then launch.
3. Hand the list to @merge-train with the order (PR-number order; stacks in stack order, e.g. settings
   slices 1 → 2 → 3–6 → 7 → 8–13). Quote any owner authorization verbatim in the brief.
4. Review its landing PR: the diff stat, every conflict resolution it reports, renumbered
   migrations/ADRs, i18n completeness. UI-heavy trains → @platform-reviewer on the landing diff.
5. Tests for the landing branch on ci-box via `/ci-test` (backend `encore test` at least for touched
   services). Record results in the landing PR.
6. Merge: `gh pr merge <landing> --admin --merge` (asks). Then the tasks PR ("Landed (#N)" in
   REMAINING-TASKS.md), Slack #claude-coord `academorix train N landed: <url>, main=<sha>`, `/linear-sync`,
   and update `docs/HANDOVER.md` §1 if the snapshot changed.
