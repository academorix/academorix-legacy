/**
 * The steps a role page's `<RolePath>` lists, read from the page's own MDX (its `steps` prop, each
 * `{ href: "…", minutes: n }`), so the home's role tile can say "6 pages · about 26 min" from the
 * same list the page draws, never a number typed twice. A role page without a path has no steps,
 * and its tile has no foot.
 */
export interface RolePathEntry {
  href: string;
  minutes: number;
}

export function rolePathSteps(raw: string): RolePathEntry[] {
  const block = /<RolePath\b[\s\S]*?\/>/.exec(raw)?.[0];
  if (!block) return [];
  return [...block.matchAll(/\{\s*href:\s*"([^"]+)",\s*minutes:\s*(\d{1,3})\s*,?\s*\}/g)].map(
    ([, href, minutes]) => ({ href, minutes: Number(minutes) }),
  );
}
