import { isWithin } from "@academorix/domain";

/*
 * Settings follow the header scope switcher (ACA-2645, AGENTS.md rule 10). A pure model, so a node
 * test loads it directly.
 */

/**
 * The settings scope for the header's active scope: that node when it is an organization or a branch,
 * else the nearest one above it (a team edits its branch); at "All" (no active node) the academy's
 * first organization, as the settings have always opened.
 */
export function settingsScopeFor<S extends { id: string; path: string; kind: string }>(
  scopes: readonly S[],
  active: { id: string; path: string } | null,
): S | null {
  if (active) {
    const exact = scopes.find((s) => s.id === active.id);
    if (exact) return exact;
    let above: S | null = null;
    for (const s of scopes)
      if (isWithin(active.path, s.path) && (!above || s.path.length > above.path.length)) above = s;
    if (above) return above;
  }
  return scopes.find((s) => s.kind === "organization") ?? scopes[0] ?? null;
}
