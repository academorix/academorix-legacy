// Academorix file contract:
// Purpose: renders `academorix help` (all groups) and `academorix help <group>` as plain text lines.
// Boundary: pure; returns lines.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md

/** @param {ReturnType<typeof import("./registry.function.mjs").createRegistry>} registry @param {string} [group] */
export function renderHelp(registry, group) {
  const lines = [];
  const groups = group ? [group] : registry.groups();
  if (group && registry.inGroup(group).length === 0) return [`unknown group: ${group}`];
  lines.push(
    group ? `academorix ${group} <command>` : "academorix <group> <command> [options]",
    "",
  );
  for (const g of groups) {
    lines.push(`${g}`);
    for (const e of registry.inGroup(g)) lines.push(`  ${e.name.padEnd(22)} ${e.summary}`);
    lines.push("");
  }
  return lines;
}
