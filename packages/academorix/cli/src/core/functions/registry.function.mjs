// Academorix file contract:
// Purpose: the command registry: looks up `<group> <name>`, lists groups for help, refuses duplicates.
// Boundary: pure; commands are loaded lazily through each entry's load().
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md

/** @param {import("../../contracts/command.contract.mjs").RegistryEntry[]} entries */
export function createRegistry(entries) {
  const byKey = new Map();
  for (const entry of entries) {
    const key = `${entry.group} ${entry.name}`;
    if (byKey.has(key)) throw new Error(`duplicate command: ${key}`);
    byKey.set(key, entry);
  }
  return {
    entries: [...byKey.values()],
    /** @returns {import("../../contracts/command.contract.mjs").RegistryEntry | undefined} */
    find: (group, name) => byKey.get(`${group} ${name}`),
    /** @returns {string[]} sorted group names */
    groups: () => [...new Set([...byKey.values()].map((e) => e.group))].sort(),
    /** @returns {import("../../contracts/command.contract.mjs").RegistryEntry[]} commands of one group, sorted by name */
    inGroup: (group) =>
      [...byKey.values()]
        .filter((e) => e.group === group)
        .sort((a, b) => a.name.localeCompare(b.name)),
  };
}
