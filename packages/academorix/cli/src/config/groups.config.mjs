// Academorix file contract:
// Purpose: the documented command groups (name and one-line meaning) shown by `academorix help`.
// Boundary: data only; a group appears here once at least one command registers under it.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
export const groupSummaries = {
  agents: "generate and check .claude from the single source .agents",
  db: "seed the local and staging databases (one command, one fast path)",
  meta: "the CLI itself",
  structure: "idempotent repo-layout migrations (--plan, --apply, --check)",
};
