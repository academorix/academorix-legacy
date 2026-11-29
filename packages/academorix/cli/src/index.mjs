// Academorix file contract:
// Purpose: the public surface of @academorix/cli: the runner and the command definition helper.
// Boundary: re-exports only.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
export { main } from "./core/run.function.mjs";
export { defineCommand } from "./core/define-command.function.mjs";
export { createRegistry } from "./core/registry.function.mjs";
