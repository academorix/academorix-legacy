import type { SettingsScopeOption, SettingsScopeSelector } from "@academorix/api";

/*
 * Settings follow the header scope switcher (ACA-2645, AGENTS.md rule 10). A framework page reads and
 * writes at the scope the header shows, as the settings service offers it (`GET /settings/scopes`:
 * the academy and the nodes under the caller's grants), and the server checks it again. Kept free of
 * runtime imports so a node test loads it directly.
 */

const within = (path: string, above: string) => path === above || path.startsWith(`${above}.`);

/**
 * The selector a page edits for the header's active scope path: the deepest offered node on that
 * path (a team edits its branch when only the branch holds the page's keys), else the academy. At
 * "All" (no active path) the academy. Never "Me" or the platform: those are not the academy's.
 */
export function frameworkSelectorFor(
  options: readonly Pick<SettingsScopeOption, "kind" | "selector" | "path">[],
  activePath: string | null,
): SettingsScopeSelector | null {
  if (activePath) {
    let best: { selector: SettingsScopeSelector; depth: number } | null = null;
    for (const o of options) {
      if (o.kind !== "node" || !o.path || !within(activePath, o.path)) continue;
      if (!best || o.path.length > best.depth)
        best = { selector: o.selector, depth: o.path.length };
    }
    if (best) return best.selector;
  }
  return options.find((o) => o.kind === "tenant")?.selector ?? null;
}
