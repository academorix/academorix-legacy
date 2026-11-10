/*
 * The configurable scope tree, product-free.
 *
 *   ScopeTypeSet       the *definition* of the levels a product offers; `defineScopeTypes()` is the
 *                      factory and the product keeps its own preset.
 *   TenantScopeConfig  which optional levels one tenant uses, plus its label overrides
 *                      ("Campus", "Squad"). `resolveScopeLevels()` merges the two.
 *   ScopeNodeShape     what this package reads from a row in the tree: `type` is a level key,
 *                      `path` is an ltree path.
 *
 * Rules of a definition: exactly one root level (no parents) and one leaf level (nobody's
 * parent), neither optional; the tree is at most MAX_SCOPE_DEPTH (5) deep.
 */

export const MAX_SCOPE_DEPTH = 5;

/** The fields of a scope node this package reads. A product's node type carries more. */
export interface ScopeNodeShape {
  id: string;
  /** A scope-type key from the product's set. */
  type: string;
  name: string;
  /** ltree path; a grant on a path covers every descendant. */
  path: string;
  parentId: string | null;
  /** Archived nodes keep their path but are not offered. Default active. */
  status?: string;
}

export interface ScopeTypeInput<K extends string = string> {
  key: K;
  /** Singular label shown in the UI (i18n key or English default). */
  label: string;
  pluralLabel: string;
  /** Levels a node of this type may sit under. Empty = the root level. */
  allowedParents: readonly NoInfer<K>[];
  /** An icon name the app maps to its icon set (e.g. `hierarchy`, `map-pin`). */
  icon: string;
  /** A tenant may switch this level off. Root and leaf can't be optional. */
  optional?: boolean;
}

export type ScopeRole = "root" | "level" | "leaf";

export interface ScopeType<K extends string = string> {
  key: K;
  label: string;
  pluralLabel: string;
  allowedParents: readonly K[];
  icon: string;
  optional: boolean;
  role: ScopeRole;
  /** 0 for the root; the longest parent chain above this level otherwise. */
  rank: number;
}

export interface ScopeTypeSet<K extends string = string> {
  /** Ordered root → leaf (by rank, then declaration order). */
  readonly types: readonly ScopeType<K>[];
  readonly keys: readonly K[];
  readonly root: ScopeType<K>;
  readonly leaf: ScopeType<K>;
  get(key: string): ScopeType<K> | undefined;
  has(key: string): key is K;
}

export class ScopeTypeError extends Error {
  override name = "ScopeTypeError";
}

/**
 * Define a product's scope levels. Throws `ScopeTypeError` when the definition breaks a rule
 * (duplicate / unknown keys, not exactly one root and one leaf, an optional root or leaf, a
 * cycle, a chain deeper than MAX_SCOPE_DEPTH, or a required level that can only sit under
 * optional ones).
 */
export function defineScopeTypes<const K extends string>(
  input: readonly ScopeTypeInput<K>[],
): ScopeTypeSet<K> {
  if (!input.length) throw new ScopeTypeError("Define at least one scope type.");
  const byKey = new Map<string, ScopeTypeInput<K>>();
  for (const t of input) {
    if (!/^[a-z][a-z0-9_]*$/.test(t.key))
      throw new ScopeTypeError(`Scope type key "${t.key}" must be snake_case.`);
    if (byKey.has(t.key)) throw new ScopeTypeError(`Scope type "${t.key}" is defined twice.`);
    byKey.set(t.key, t);
  }
  for (const t of input) {
    for (const p of t.allowedParents) {
      if (p === t.key) throw new ScopeTypeError(`Scope type "${t.key}" can't be its own parent.`);
      if (!byKey.has(p))
        throw new ScopeTypeError(`Scope type "${t.key}" allows unknown parent "${p}".`);
    }
  }
  const roots = input.filter((t) => t.allowedParents.length === 0);
  if (roots.length !== 1)
    throw new ScopeTypeError(
      `Exactly one scope type must be the root (no parents); found ${roots.length}.`,
    );
  const parentKeys = new Set(input.flatMap((t) => t.allowedParents as readonly string[]));
  const leaves = input.filter((t) => !parentKeys.has(t.key));
  if (leaves.length !== 1)
    throw new ScopeTypeError(
      `Exactly one scope type must be the leaf (nobody's parent); found ${leaves.length}.`,
    );
  const root = roots[0]!;
  const leaf = leaves[0]!;
  if (root.optional) throw new ScopeTypeError(`The root level "${root.key}" can't be optional.`);
  if (leaf.optional) throw new ScopeTypeError(`The leaf level "${leaf.key}" can't be optional.`);

  // rank = longest chain of parents above a type (detects cycles).
  const rank = new Map<string, number>();
  const visiting = new Set<string>();
  const rankOf = (key: string): number => {
    const known = rank.get(key);
    if (known !== undefined) return known;
    if (visiting.has(key)) throw new ScopeTypeError(`Scope types form a cycle through "${key}".`);
    visiting.add(key);
    const parents = byKey.get(key)!.allowedParents;
    const r = parents.length ? Math.max(...parents.map(rankOf)) + 1 : 0;
    visiting.delete(key);
    rank.set(key, r);
    return r;
  };
  for (const t of input) rankOf(t.key);
  if (rankOf(leaf.key) + 1 > MAX_SCOPE_DEPTH)
    throw new ScopeTypeError(
      `The longest chain of levels is ${rankOf(leaf.key) + 1}; the maximum is ${MAX_SCOPE_DEPTH}.`,
    );
  for (const t of input) {
    if (t === root || t.optional) continue;
    if (!t.allowedParents.some((p) => !byKey.get(p)!.optional))
      throw new ScopeTypeError(
        `Required level "${t.key}" must allow at least one required parent.`,
      );
  }

  const types: ScopeType<K>[] = input
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rankOf(a.t.key) - rankOf(b.t.key) || a.i - b.i)
    .map(({ t }) => ({
      key: t.key,
      label: t.label,
      pluralLabel: t.pluralLabel,
      allowedParents: [...t.allowedParents],
      icon: t.icon,
      optional: t === root || t === leaf ? false : (t.optional ?? false),
      role: t === root ? "root" : t === leaf ? "leaf" : "level",
      rank: rankOf(t.key),
    }));
  const index = new Map(types.map((t) => [t.key as string, t]));
  return {
    types,
    keys: types.map((t) => t.key),
    root: index.get(root.key)!,
    leaf: index.get(leaf.key)!,
    get: (key) => index.get(key),
    has: (key): key is K => index.has(key),
  };
}

// ---------------------------------------------------------------------------------------------
// Per-tenant configuration

export interface ScopeLabelOverride {
  label?: string;
  pluralLabel?: string;
}

/** One tenant's choice of levels and its renamed labels. */
export interface TenantScopeConfig {
  /** Level keys the tenant uses. Root and leaf are always on, listed or not. */
  enabled: readonly string[];
  labels?: Readonly<Record<string, ScopeLabelOverride>>;
}

export interface ScopeLevel<K extends string = string> extends ScopeType<K> {
  enabled: boolean;
  /** The definition's label before the tenant's override. */
  defaultLabel: string;
  defaultPluralLabel: string;
  /** `allowedParents` narrowed to enabled levels. */
  parentsInUse: readonly K[];
}

/** A type set resolved against one tenant's config. Plain data — safe to put in context. */
export interface ScopeLevels<K extends string = string> {
  /** Every level in root → leaf order, enabled or not. */
  all: readonly ScopeLevel<K>[];
  /** The enabled levels, root → leaf. */
  enabled: readonly ScopeLevel<K>[];
  root: ScopeLevel<K>;
  leaf: ScopeLevel<K>;
}

export function resolveScopeLevels<K extends string>(
  set: ScopeTypeSet<K>,
  config: TenantScopeConfig = { enabled: set.keys },
): ScopeLevels<K> {
  const on = new Set<string>(config.enabled);
  on.add(set.root.key);
  on.add(set.leaf.key);
  const all = set.types.map((t): ScopeLevel<K> => {
    const o = config.labels?.[t.key];
    return {
      ...t,
      enabled: on.has(t.key),
      defaultLabel: t.label,
      defaultPluralLabel: t.pluralLabel,
      label: o?.label?.trim() || t.label,
      pluralLabel: o?.pluralLabel?.trim() || o?.label?.trim() || t.pluralLabel,
      parentsInUse: t.allowedParents.filter((p) => on.has(p)),
    };
  });
  const enabled = all.filter((l) => l.enabled);
  return {
    all,
    enabled,
    root: all.find((l) => l.role === "root")!,
    leaf: all.find((l) => l.role === "leaf")!,
  };
}

/** The tenant's word for a level ("Campus"), singular or plural. Unknown keys echo the key. */
export function levelLabel(
  levels: ScopeLevels,
  key: string,
  opts: { plural?: boolean } = {},
): string {
  const l = levels.all.find((x) => x.key === key);
  if (!l) return key;
  return opts.plural ? l.pluralLabel : l.label;
}

/**
 * Enabled levels worth showing: a level with exactly one (active) node is hidden — the
 * default organization, a single branch — and so is an empty one. The root always has one
 * node, so it is hidden unless `keepRoot`.
 */
export function visibleScopeLevels<K extends string>(
  levels: ScopeLevels<K>,
  nodes: readonly ScopeNodeShape[],
  opts: { keepRoot?: boolean } = {},
): ScopeLevel<K>[] {
  return levels.enabled.filter((l) => {
    if (l.role === "root" && opts.keepRoot) return true;
    return nodes.filter((n) => n.type === l.key && n.status !== "archived").length > 1;
  });
}

/** ltree containment: `scopePath` is `grantedPath` or one of its descendants. */
export function isWithin(scopePath: string, grantedPath: string): boolean {
  return scopePath === grantedPath || scopePath.startsWith(`${grantedPath}.`);
}
