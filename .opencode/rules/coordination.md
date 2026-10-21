# Coordination — batches, budget, Slack, Linear

Source: memory `feedback-batch-overview`, `feedback-agent-budget-per-session`,
`feedback-delegation-rule`, `project-implement-only-phase`, docs/HANDOVER.md §2, §4, §8,
`.agents/rules/concurrent-sessions.md`.

## Batch overview first
Before any batch (implementation run, merge train, audit, sync, heavy test run) post a compact table:
1. **Scope** — rows/PRs by area with ids; 2. **Expected results** — PRs, docs, Linear changes;
3. **Resources** — agents/lanes, heavy.sh slots, model, free memory/disk; 4. **Time**;
5. **Risks** — conflicts, OOM, cost, anything touching main/prod; 6. **Owner needs**;
7. **After it** — the next step it unlocks.
Then launch (owner is often away — away mode 2026-10-18). Stop only for what is genuinely the owner's:
secret values, prod deploy, spending money, legal sign-off.

## Agent budget (one shared Mac)
- **At most 5 builders plus 2 read-only helpers at a time, per session** (owner, 2026-10-18; rises to 10 only on the owner's word after a clean merge train). Each builder owns one issue, its own worktree and branch; spread them across areas (services / console / mobile) and never give two concurrent builders the same migration folder, i18n locale file, settings registry or generated client — queue those. The Linear sync and `@merge-train` each run **alone** (no builders at the same time). Read-only helpers: `@inspector`, `@platform-reviewer`, `@explore`.
  Hard ceiling: Academorix ≤ 8 concurrent agents across all sessions; drop to 6 when another project
  announces a Playwright/simulator window. Pause new builders on `HIGH-LOAD` / `LOW-MEM`.
- **Wait before you report.** A stage or batch is finished only when every subagent you started has
  reported; never reply "done" with one still running in the background.
- Every typecheck/lint through heavy.sh. Watch `/tmp/figentra-resources.log` (`HIGH-LOAD`, `LOW-MEM`,
  `LOW-DISK`); prune clean worktrees when free disk < 15 GB (never `mkt-*`).
- Route by risk: tenancy/security/money/medical/merge decisions → the strongest model (coordinator);
  feature work → builders; docs/summaries → the cheapest model.

## Slack (no PII, no secrets, ever)
- **#claude-coord C0C9WPEK0TX** — cross-session: heavy-run start/finish, train landed
  (`academorix train X landed: <url>, main=<sha>`).
- **#acx-blockers C0C9VTTC9GT** — only items that truly need the owner.
- #claude-academorix C0CA3V1SKS5 — batch overviews and results. #acx-marketing C0CA5RJHE3E.
- Everything else for the owner: a REMAINING-TASKS row / Linear issue labelled `owner: you`; keep going.

## Linear (team ACA)
- Projects: **v1.0 Launch (pilot)**, **v1.1**, **v1.2**, **Later**. Titles start with the row id
  (`2.36 …`) — the join key. `REMAINING-TASKS.md` is the source; Linear mirrors it.
- **Never move an issue backwards** out of a started/completed state. Never cancel an issue whose row
  disappeared — label it `needs-check`.
- Sync after every train and run (`/linear-sync`).

## Owner authority in prompts
Sub-agents refuse risky steps unless the owner's authorization is **quoted** in their prompt. When a
brief relies on an owner decision, quote it verbatim with its date and source (e.g.
docs/runbooks/owner-decisions-2026-10-18.md). Never invent or paraphrase an authorization.

## Never
Set/read secrets; deploy prod without the gates; start paid EAS builds unasked; stop or edit another
session's work; touch `mkt/*`.

## Always delegate (owner rule, 2026-10-18)
**Every task goes to a subagent. The main session only plans, briefs, reviews results and reports.** This keeps its context small and cheap:
- Never read large files, run builds or tests, or edit code in the main session. Brief a subagent instead (`@service-builder`, `@console-builder`, `@mobile-builder`, `@test-engineer`, `@merge-train`, `@platform-reviewer`, `@inspector`, `@explore`, `@simulator-qa`, `@e2e-runner`, `@screenshot`).
- Each brief is self-contained: the task, files and area, the owner's decisions quoted verbatim, the rules to follow, what done looks like, and what to report. Subagents can't see the main session's history.
- Ask subagents for **short** reports: result, PR URL, checks run, what's left, owner steps. Not file dumps.
- Before writing a brief, check whether a subagent is already working on that task.
