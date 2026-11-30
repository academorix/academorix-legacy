// Academorix file contract:
// Purpose: accepts the old root-script names (`gen:client`, `api:catalogue:check`) as commands: `academorix gen:client` runs `gen client`, and the runner prints the new name.
// Boundary: pure lookup in config/legacy-scripts.config.mjs (written by `structure tools --apply`); a name that is not in the table is not a legacy name.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { legacyScripts } from "../../config/legacy-scripts.config.mjs";

/** @param {string} name an old root script name @param {Record<string, string>} [table] @returns {string[] | null} the words of the new command, or null */
export function expandLegacy(name, table = legacyScripts) {
  if (!name.includes(":") && !Object.hasOwn(table, name)) return null;
  const target = Object.hasOwn(table, name) ? table[name] : null;
  return target ? target.split(" ") : null;
}
