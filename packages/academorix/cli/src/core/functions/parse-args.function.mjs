// Academorix file contract:
// Purpose: parses the arguments after `<group> <name>` against the command's declared options.
// Boundary: pure; unknown options are an error, never ignored.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { parseArgs } from "node:util";

/** @param {string[]} argv @param {Record<string, import("../../contracts/command.contract.mjs").CommandOption>} [declared] */
export function parseCommandArgs(argv, declared = {}) {
  const options = { help: { type: "boolean", short: "h" }, ...declared };
  const { values, positionals } = parseArgs({
    args: argv,
    options,
    allowPositionals: true,
    strict: true,
  });
  return { options: values, args: positionals };
}
