# Phased execution — small phases, then compact

Source: owner rules `~/.claude/rules/phased-execution.md` and `PHASED_WORKFLOW.md`.

- Work in phases of **8–12 tool calls**: understand → implement one unit → verify → write progress
  down → compact. Never read everything "just in case".
- Keep state in files, not in context: the branch, the PR body, `REMAINING-TASKS.md`, the release
  record, a short progress note in the PR. After a compaction reload only what the next phase needs.
- Compact (`/compact`) after a unit of work, after reading big files (> 30 KB), or after 5+ file reads
  in one step.
- Typical endpoint task: design (contract, placement) → schema + migration → API + authz + tenancy →
  tests + client regen + docs. Each phase ends green before the next starts.
- Near a usage limit: no parallel fan-out; run sequentially and commit often so a cut-off loses little.
