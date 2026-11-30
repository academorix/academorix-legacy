/*
 * Where a member may post or go live. `home.postPaths` / `home.livePaths` are the nodes the
 * caller holds a role on (`["elite"]` for an owner, team paths for a coach), not every audience
 * they may use: an owner may post to any team under the academy. This expands them to every node
 * at or under those paths in the academy's scope tree. The server checks each choice again.
 */
export interface ScopeNode {
  path: string;
  status?: string | null;
}

export function expandAudiencePaths(
  paths: readonly string[],
  scopes: readonly ScopeNode[],
): string[] {
  const within = (p: string) => paths.some((g) => p === g || p.startsWith(`${g}.`));
  const nodes = scopes
    .filter((s) => s.status !== "archived" && within(s.path))
    .map((s) => s.path)
    .sort((a, b) => a.localeCompare(b));
  // A path the tree does not know still shows (the server allowed it).
  for (const g of [...paths].reverse()) if (!nodes.includes(g)) nodes.unshift(g);
  return nodes;
}
