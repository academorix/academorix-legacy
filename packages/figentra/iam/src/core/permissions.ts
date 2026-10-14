/*
 * The permission catalog — every action the product can authorise, as dotted keys
 * (`athletes.create`, `invoices.refund`). Keys are data, not code: a role bundles them,
 * a grant assigns a role (or one permission) on a scope path, and `check()` evaluates them.
 */

export interface PermissionSpec {
  /** Short sentence-case label for the Access UI ("Create athletes"). */
  label: string;
  /** Grouping in the Access UI ("Athletes", "Commerce"). */
  group: string;
  description?: string;
  /**
   * Never granted by a wildcard (`"*"`, `"athletes.*"`): a role has to name it. Used for
   * special-category data (safeguarding cases, the medical card) so "owner has everything"
   * can't silently include it.
   */
  restricted?: boolean;
}

export interface PermissionInfo<P extends string> extends PermissionSpec {
  key: P;
}

/** Every dotted prefix of a key: `"a.b.c"` → `"a" | "a.b"`. */
type Prefixes<K extends string> = K extends `${infer H}.${infer T}`
  ? H | `${H}.${Prefixes<T>}`
  : never;

/** An exact key, `"*"` (everything not restricted) or `"<prefix>.*"`. */
export type PermissionPattern<P extends string> = P | "*" | `${Prefixes<P>}.*`;

export interface PermissionCatalog<P extends string> {
  readonly keys: readonly P[];
  has(key: string): key is P;
  info(key: P): PermissionInfo<P>;
  /** Grouped for display, in definition order. */
  groups(): { group: string; permissions: PermissionInfo<P>[] }[];
  /**
   * Keys a pattern names. Wildcards skip restricted keys; an exact key is returned as is.
   * Throws when the pattern names nothing — a typo in a role must fail loudly.
   */
  expand(pattern: PermissionPattern<P> | string): P[];
}

const KEY = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

export function definePermissions<const T extends Record<string, PermissionSpec>>(
  specs: T,
): PermissionCatalog<Extract<keyof T, string>> {
  type P = Extract<keyof T, string>;
  const keys = Object.keys(specs) as P[];
  for (const k of keys) {
    if (!KEY.test(k))
      throw new Error(
        `definePermissions: "${k}" is not a dotted lower-case key (e.g. "athletes.create")`,
      );
  }
  const set = new Set<string>(keys);
  const info = (key: P): PermissionInfo<P> => {
    const spec = specs[key];
    if (!spec) throw new Error(`Unknown permission "${key}"`);
    return { key, ...spec };
  };
  return {
    keys,
    has: (key: string): key is P => set.has(key),
    info,
    groups() {
      const out = new Map<string, PermissionInfo<P>[]>();
      for (const k of keys) {
        const i = info(k);
        const list = out.get(i.group) ?? [];
        list.push(i);
        out.set(i.group, list);
      }
      return [...out].map(([group, permissions]) => ({ group, permissions }));
    },
    expand(pattern) {
      let hit: P[];
      if (pattern === "*") hit = keys.filter((k) => !specs[k]!.restricted);
      else if (pattern.endsWith(".*")) {
        const prefix = pattern.slice(0, -1); // keep the dot
        hit = keys.filter((k) => k.startsWith(prefix) && !specs[k]!.restricted);
      } else hit = set.has(pattern) ? [pattern as P] : [];
      if (hit.length === 0)
        throw new Error(`Permission pattern "${pattern}" matches no permission`);
      return hit;
    },
  };
}
