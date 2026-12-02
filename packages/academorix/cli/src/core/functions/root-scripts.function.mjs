// Academorix file contract:
// Purpose: the root-scripts guard (ACA-2999): finds a root package.json script that is not an allowed entry point or a recorded gate alias.
// Boundary: pure; the caller passes the scripts, the two tables and a reader for the gate files. No IO here.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md

/**
 * @typedef {{ command: string, calledBy: string[] }} PendingRootScript
 * @param {object} input
 * @param {Record<string, string>} input.scripts the root package.json `scripts`
 * @param {string[]} input.allowed the allowed entry points
 * @param {Record<string, PendingRootScript>} input.pending the aliases a gate file still calls
 * @param {(file: string) => string | null} input.read the text of a repo file, null when it is missing
 * @returns {string[]} one line per finding; empty when the root package.json is clean
 */
export function rootScriptFindings({ scripts, allowed, pending, read }) {
  const findings = [];
  for (const [name, body] of Object.entries(scripts)) {
    if (allowed.includes(name)) continue;
    const row = pending[name];
    if (!row) {
      findings.push(
        `root script "${name}" is not allowed: a repository task is a command; add src/core/commands/<group>/<name>.command.mjs and one row in commands/index.mjs, then call \`pnpm academorix <group> <name>\``,
      );
      continue;
    }
    const want = `pnpm academorix ${row.command}`;
    if (body !== want)
      findings.push(`root script "${name}" must be exactly \`${want}\` (it is \`${body}\`)`);
    const callers = row.calledBy.filter((file) => {
      const text = read(file);
      return (
        text !== null && new RegExp(`pnpm (?:run )?${escapeRegExp(name)}(?![\\w:-])`).test(text)
      );
    });
    if (callers.length === 0)
      findings.push(
        `root script "${name}" is no longer called by ${row.calledBy.join(", ")}: delete it from package.json and from pendingRootScripts`,
      );
  }
  for (const name of Object.keys(pending))
    if (!Object.hasOwn(scripts, name))
      findings.push(
        `pendingRootScripts lists "${name}", which package.json does not have: delete the row`,
      );
  return findings;
}

/** @param {string} text */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
