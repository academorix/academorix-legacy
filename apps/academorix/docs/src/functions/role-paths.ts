import type { Lang } from "./i18n.function";

/** One page of a role path, as the role page writes it. */
export interface RolePathEntry {
  href: string;
  minutes: number;
}

function isEntry(value: unknown): value is RolePathEntry {
  return (
    typeof value === "object" &&
    value !== null &&
    "href" in value &&
    "minutes" in value &&
    typeof value.href === "string" &&
    typeof value.minutes === "number"
  );
}

/**
 * The role paths next.config.mjs read from the role pages at build time (`HELP_ROLE_PATHS`,
 * lib/role-path-facts.mjs), as `{ "<slug>[.<lang>]": [{ href, minutes }, …] }`; anything malformed
 * is left out, so a tile shows no foot rather than a wrong one.
 */
export function parseRolePaths(value: string | undefined): Map<string, RolePathEntry[]> {
  const out = new Map<string, RolePathEntry[]>();
  let data: unknown;
  try {
    data = JSON.parse(value ?? "{}");
  } catch {
    return out;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return out;
  for (const [key, steps] of Object.entries(data)) {
    if (Array.isArray(steps) && steps.every(isEntry)) out.set(key, steps);
  }
  return out;
}

/** A role's path in the reader's language: its translation's own, else the English page's. */
export function rolePathFor(
  paths: ReadonlyMap<string, RolePathEntry[]>,
  slug: string,
  lang: Lang,
): RolePathEntry[] {
  return paths.get(`${slug}.${lang}`) ?? paths.get(slug) ?? [];
}
