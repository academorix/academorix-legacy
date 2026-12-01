// Academorix file contract:
// Purpose: `academorix meta list`: prints the registry (group, name, summary) as JSON, for docs and for the migration plans.
// Boundary: read-only.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { commands } from "../index.mjs";
import { defineCommand } from "#core/functions/define-command.function.mjs";

export default defineCommand({
  group: "meta",
  name: "list",
  summary: "print every registered command as JSON",
  run: ({ io }) => {
    const rows = commands.map(({ group, name, summary }) => ({ group, name, summary }));
    io.out(JSON.stringify(rows, null, 2));
  },
});
