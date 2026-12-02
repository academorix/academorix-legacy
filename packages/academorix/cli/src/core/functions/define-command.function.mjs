// Academorix file contract:
// Purpose: validates and returns a command definition, so a malformed command fails when it loads, not when it runs.
// Boundary: pure; no IO.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { NAME_PATTERN } from "../../contracts/command.contract.mjs";

const KEBAB = NAME_PATTERN;

/** @param {import("../../contracts/command.contract.mjs").CommandDefinition} def */
export function defineCommand(def) {
  if (!KEBAB.test(def.group))
    throw new Error(`command group "${def.group}" must be lowercase kebab-case`);
  if (!KEBAB.test(def.name))
    throw new Error(`command name "${def.name}" must be lowercase kebab-case`);
  if (typeof def.summary !== "string" || def.summary.length === 0) {
    throw new Error(`command ${def.group} ${def.name} needs a summary`);
  }
  if (typeof def.run !== "function")
    throw new Error(`command ${def.group} ${def.name} needs a run function`);
  if (def.passthrough !== undefined && typeof def.passthrough !== "boolean")
    throw new Error(`command ${def.group} ${def.name}: passthrough must be a boolean`);
  return def;
}
