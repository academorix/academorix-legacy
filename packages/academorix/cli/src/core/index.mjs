// Academorix file contract:
// Purpose: the public surface of @academorix/cli: the runner and the command definition helper.
// Boundary: re-exports only.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
export { main } from "./functions/run.function.mjs";
export { defineCommand } from "./functions/define-command.function.mjs";
export { createRegistry } from "./functions/registry.function.mjs";
