# OpenCode prompts: finish everything in Linear

> **Retired.** OpenCode delegation was superseded (ADR 0001, status Superseded 2026-10-15); work now runs as Claude Code lanes on the build box. These prompts also tell the coordinator to read `docs/history/HANDOVER.md` section 0, itself a historical snapshot. Kept in place because `.opencode/agent/coordinator.md` names it; archive target: `docs/history/archive/2026/OPENCODE-PROMPTS.md`.

These are paste-ready prompts for the OpenCode **coordinator** (Kimi K3) in `~/Projects/academorix-opencode`.
They read **Linear live** (team ACA; projects **v1.0 Launch (pilot)**, **v1.1**, **v1.2**, **Later**), so they don't go stale.

## How to use them
- Run **one prompt at a time** and wait for its report before the next.
- Before every prompt, run `git pull --ff-only` in `~/Projects/academorix-opencode`, or ask the coordinator to.
- The coordinator **never does the work itself** (see `.opencode/rules/coordination.md`). Every issue goes to **one subagent** with a self-contained brief, and the main session only plans, reviews and reports.
- **Order:** finish v1.0 first. Within a project, take **In Review → In Progress → Todo/Backlog**.
- **Stop for the owner** on anything owner-only: secrets, store consoles, production approval, the Apple and Google accounts, legal, money. Assign the issue to the owner, add the exact steps as a comment, and move on.

---

## P0. Start of every session
```
Read docs/history/HANDOVER.md §0 and .opencode/rules/coordination.md. Delegate a read-only @explore subagent to run /state and report in under 15 lines: what's live, what's in flight, open PRs, and the next §0 queue item. Do no work in this main session.
```

## P1. Linear sync (run after every batch)
```
Delegate to one subagent: run /linear-sync for team ACA, all four projects.
- Reflect every merged and open PR since the last sync. Follow the Done rule in .opencode/command/linear-sync.md exactly: "Slice landed" is In Progress, owner-labelled issues are never closed by an agent, and if more than 5 issues would close, close none and list them with evidence. Never move an issue backwards.
- Create missing issues for open work, and for owner steps (assigned to the owner).
- Report counts per state for each project, in under 10 lines.
```

## P2. Triage: build the work list (no code)
```
Delegate to a read-only @explore subagent: list every open ACA issue in project "<PROJECT>" with state In Review, In Progress, Todo or Backlog. For each one, give:
- id;
- title;
- state;
- linked PR or branch, if any;
- owner-only (yes or no, with the reason);
- size (S under 300 lines, M under 2,000, L larger, meaning it needs slicing);
- dependencies.

Order it In Review first, then In Progress, then Todo/Backlog, with dependencies before dependents. Save it to docs/plans/worklist-<project>-<date>.md on a branch, open a draft PR, and report the counts plus the first 10 items.
```
Use "v1.0 Launch (pilot)" first, then "v1.1", "v1.2" and "Later".

## P3. Finish everything In Review (PR already open)
```
For each ACA issue in project "<PROJECT>" with state In Review, up to 5 in parallel (distinct areas, per coordination.md), delegate to @platform-reviewer and then to the right builder:
1. @platform-reviewer reviews the linked PR against the issue, AGENTS.md and .opencode/rules. It reports PASS or BLOCK with findings.
2. On BLOCK, the matching builder (@service-builder, @console-builder or @mobile-builder) fixes the findings on the same branch.
3. @test-engineer runs the touched suites in CI on the pull request (GitHub-hosted runners). Never on the Mac.
4. If it's green, add the PR to the next merge train (P6) instead of merging it alone. Comment the result on the Linear issue.

Report after every 5 issues: done, blocked (with why), and next. Stop after 10 issues and wait for me.
```

## P4. Finish everything In Progress (partly done)
```
For each ACA issue in project "<PROJECT>" with state In Progress, up to 5 in parallel (distinct areas, per coordination.md):
1. Delegate to @explore: read the issue, its comments (the "remaining" part), the linked PRs and branches, and its REMAINING-TASKS.md row. Report what exactly is left, in 5 lines.
2. If what's left is owner-only, assign the issue to the owner, post the steps as a comment, and move on.
3. Otherwise run /implement-row <row-id> with ONE builder. Branch bl/<row>-<slice> from fresh origin/main, or continue the issue's existing branch after merging origin/main. Quote any owner decision from docs/runbooks/owner-decisions-2026-10-18.md verbatim in the brief. Typecheck and lint via heavy.sh; tests in CI on the pull request. Open a draft PR and link it on the issue.

Report after every 5 issues. Stop after 10 and wait for me.
```

## P5. Implement Todo/Backlog
```
Take the next 5 issues from docs/plans/worklist-<project>-<date>.md with state Todo/Backlog that aren't owner-only. Run them in parallel, up to 5 builders (one per issue, distinct areas, per coordination.md).
- Size L: the builder ships the first slice (2,000 lines or fewer) and creates a follow-up issue for the rest.
- Size S or M: one PR.
- Every brief: the issue text, the files and area, the owner decisions quoted verbatim, the rules (two-layer tenancy, idempotency, i18n in en/ar/ru, sport-agnostic, ui.md, no secrets, a test for any new logic), and what done looks like (draft PR, typecheck and lint green, tests green in CI).
- Move each issue to In Review with its PR linked.

Report when all 5 are done, then wait for me.
```

## P6. Merge train (land the reviewed PRs)
```
Delegate to @merge-train: land every PR that passed P3 or P5 review for project "<PROJECT>", using the recipe in HANDOVER §7.
- Integration branch from fresh origin/main.
- Merge in PR order. Renumber colliding migrations and ADRs. Keep en/ar/ru complete.
- Regenerate the settings registry, Encore client, route inventories and query-key baseline.
- Typecheck via heavy.sh.
- Run encore test and API e2e in CI (backend.yml, api-e2e.yml) BEFORE landing.
- Land with gh pr merge --admin --merge, then the REMAINING-TASKS tasks PR.
- Post to #claude-coord.
Then run P1 (Linear sync). Report the landing PR, the new main sha, and the PRs skipped and why.
```

## P7. Owner-step sweep
```
Delegate to @explore: list every open ACA issue assigned to the owner, or labelled Blocked, across all projects. Group them by tool or account: Apple/App Store, Google Play, Stripe, AWS, Cloudflare, Encore secrets, Sentry, Resend, Sanity, legal, other. For each, give the exact click-by-click or one-command step (names only, never secret values), taken from the issue, HANDOVER §3.2 or the runbooks. Write it to docs/plans/owner-steps-<date>.md and report the counts per group.
```

## P8. Release check before any deploy
```
Delegate to @explore: run /deploy-check (read-only). Check:
- /health on api. and staging.api.;
- the Encore rollouts for prod and staging, and which commit each runs;
- the Cloudflare Worker deploy dates for console and landing, staging and prod;
- the latest EAS builds and their commits.
Compare each with origin/main and list what's behind. Report in under 12 lines.
```

---

## Suggested loop until everything is Done
1. P0, then P2 for **v1.0 Launch**.
2. P3 for v1.0, then P6 and P1.
3. P4 for v1.0, then P6 and P1.
4. P5 for v1.0, repeated until there's no Todo left, then P6 and P1.
5. P7, so the owner clears their steps.
6. P8, then deploy through CI (HANDOVER §5.4); production waits for the owner's GitHub Environment approval.
7. Repeat steps 1–6 for **v1.1**, then **v1.2**, then **Later**.

Each prompt stops at 5–10 issues, so you stay in control and can check the cost between batches.
