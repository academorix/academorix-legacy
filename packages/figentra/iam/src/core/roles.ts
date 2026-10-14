import type { PermissionCatalog, PermissionPattern } from "./permissions";

/*
 * A role is a named bundle of permissions. An entry is a pattern (`"athletes.*"`) or a
 * pattern with a condition (`{ permission: "attendance.take", when: "own-teams" }`), so a
 * coach's "take attendance" means "for the teams they coach", not "anywhere in scope".
 */

export type RoleEntry<P extends string, C extends string> =
  | PermissionPattern<P>
  | {
      permission: PermissionPattern<P>;
      /** Every listed condition must hold. */
      when: C | readonly C[];
    };

export interface RoleSpec<P extends string, C extends string> {
  label: string;
  description?: string;
  permissions: readonly RoleEntry<P, C>[];
  /** Removed after expansion (e.g. admin = everything except billing). */
  except?: readonly P[];
}

export interface RoleDefinition<K extends string, P extends string, C extends string> {
  key: K;
  label: string;
  description: string;
  /**
   * permission → the alternative condition sets under which the role holds it. An empty set
   * means unconditionally; it absorbs any conditional alternative for the same key.
   */
  grants: ReadonlyMap<P, readonly (readonly C[])[]>;
}

export function defineRole<K extends string, P extends string, C extends string = never>(
  catalog: PermissionCatalog<P>,
  key: K,
  spec: RoleSpec<NoInfer<P>, C>,
): RoleDefinition<K, P, C> {
  const grants = new Map<P, (readonly C[])[]>();
  const add = (p: P, when: readonly C[]) => {
    const alts = grants.get(p) ?? [];
    if (alts.some((a) => a.length === 0)) return; // already unconditional
    if (when.length === 0) grants.set(p, [[]]);
    else if (!alts.some((a) => a.length === when.length && a.every((c) => when.includes(c))))
      grants.set(p, [...alts, [...when]]);
  };
  for (const entry of spec.permissions) {
    const pattern = typeof entry === "string" ? entry : entry.permission;
    const when: readonly C[] =
      typeof entry === "string" ? [] : typeof entry.when === "string" ? [entry.when] : entry.when;
    for (const p of catalog.expand(pattern)) add(p, when);
  }
  for (const p of spec.except ?? []) {
    if (!catalog.has(p)) throw new Error(`defineRole(${key}): unknown permission "${p}" in except`);
    grants.delete(p);
  }
  return { key, label: spec.label, description: spec.description ?? "", grants };
}

/**
 * Define several roles at once; keys keep their order (used for display and messages).
 * `conditions` only types the `when` keys — pass the product's condition set.
 */
export function defineRoles<P extends string, C extends string, const K extends string>(
  catalog: PermissionCatalog<P>,
  conditions: { readonly [X in C]: unknown },
  specs: Record<K, RoleSpec<NoInfer<P>, NoInfer<C>>>,
): { readonly [R in K]: RoleDefinition<R, P, C> } {
  const out = {} as { [R in K]: RoleDefinition<R, P, C> };
  for (const key of Object.keys(specs) as K[]) {
    for (const e of specs[key].permissions)
      if (typeof e !== "string")
        for (const c of typeof e.when === "string" ? [e.when] : e.when)
          if (!Object.hasOwn(conditions, c))
            throw new Error(`defineRoles(${key}): unknown condition "${c}"`);
    out[key] = defineRole(catalog, key, specs[key]);
  }
  return out;
}
