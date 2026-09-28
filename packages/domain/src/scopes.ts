import type { Id } from "./ids";
import { scopeLabel } from "./structure";
import { isWithin, type ScopeNode } from "./tenancy";

/*
 * The configurable scope tree (TASKLIST.md → "Configurable scope tree").
 *
 *   ScopeTypeSet   the *definition* of the levels a product offers — `defineScopeTypes()` is the
 *                  factory; `ACADEMORIX_SCOPE_TYPES` is Academorix's preset.
 *   TenantScopeConfig  which optional levels one tenant uses, plus its label overrides
 *                  ("Campus", "Squad"). `resolveScopeLevels()` merges the two.
 *   ScopeNode      a row in the tree (`tenancy.ts`), `type` = a level key, `path` = ltree.
 *
 * Rules (enforced here, not in the UI):
 *   - exactly one root level (no parents) and one leaf level (nobody's parent); neither is
 *     optional, so a tenant can never switch them off;
 *   - a node's parent must be of an enabled level listed in its type's `allowedParents`;
 *   - the tree is at most MAX_SCOPE_DEPTH (5) deep;
 *   - a leaf has no children; paths are `parent.path + "." + label`.
 *
 * A venue/facility is a resource, not a scope. The preset's optional `region` level is a
 * grouping; the commercial Region (currency, tax, locale, time zone) stays a setting that is
 * inherited down the tree (`resolveScopeSettings`), whichever levels a tenant uses.
 */

export const MAX_SCOPE_DEPTH = 5;
const MAX_LABEL_LENGTH = 32;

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

/** Academorix: academy (root) → organization? → region? → branch? → team (leaf). */
export const ACADEMORIX_SCOPE_TYPES = defineScopeTypes([
  { key: "academy", label: "Academy", pluralLabel: "Academies", allowedParents: [], icon: "house" },
  {
    key: "organization",
    label: "Organization",
    pluralLabel: "Organizations",
    allowedParents: ["academy"],
    icon: "briefcase",
    optional: true,
  },
  {
    key: "region",
    label: "Region",
    pluralLabel: "Regions",
    allowedParents: ["academy", "organization"],
    icon: "globe",
    optional: true,
  },
  {
    key: "branch",
    label: "Branch",
    pluralLabel: "Branches",
    allowedParents: ["academy", "organization", "region"],
    icon: "map-pin",
    optional: true,
  },
  {
    key: "team",
    label: "Team",
    pluralLabel: "Teams",
    allowedParents: ["academy", "organization", "region", "branch"],
    icon: "persons",
  },
]);

export type AcademorixScopeTypeKey = (typeof ACADEMORIX_SCOPE_TYPES.keys)[number];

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

/** Common shapes for the Academorix preset. */
export const ACADEMORIX_SCOPE_PRESETS = {
  /** A single-venue academy: academy → team. */
  single: { enabled: ["academy", "team"] },
  /** Venues under one brand: academy → branch → team. */
  branches: { enabled: ["academy", "branch", "team"] },
  /** A chain: academy → organization → branch → team. */
  chain: { enabled: ["academy", "organization", "branch", "team"] },
} as const satisfies Record<string, TenantScopeConfig>;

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

/** Problems with a tenant's config, or [] when it can be saved. */
export function validateTenantScopeConfig(set: ScopeTypeSet, config: TenantScopeConfig): string[] {
  const issues: string[] = [];
  for (const k of config.enabled) if (!set.has(k)) issues.push(`Unknown level "${k}".`);
  if (!config.enabled.includes(set.root.key))
    issues.push(`${set.root.label} is always the top level.`);
  if (!config.enabled.includes(set.leaf.key))
    issues.push(`${set.leaf.label} is always the bottom level.`);
  for (const [k, o] of Object.entries(config.labels ?? {})) {
    if (!set.has(k)) {
      issues.push(`Label for unknown level "${k}".`);
      continue;
    }
    for (const v of [o.label, o.pluralLabel]) {
      if (v === undefined) continue;
      if (!v.trim()) issues.push(`${set.get(k)!.label}: a label can't be blank.`);
      else if (v.trim().length > MAX_LABEL_LENGTH)
        issues.push(`${set.get(k)!.label}: ${MAX_LABEL_LENGTH} characters at most.`);
    }
  }
  return issues;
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

/** Enabled levels a node of `childType` may be placed under (empty for the root). */
export function allowedParentLevels(levels: ScopeLevels, childType: string): readonly string[] {
  return levels.all.find((l) => l.key === childType && l.enabled)?.parentsInUse ?? [];
}

/**
 * Enabled levels worth showing: a level with exactly one (active) node is hidden — the
 * default organization, a single branch — and so is an empty one. The root always has one
 * node, so it is hidden unless `keepRoot`.
 */
export function visibleScopeLevels<K extends string>(
  levels: ScopeLevels<K>,
  nodes: readonly ScopeNode[],
  opts: { keepRoot?: boolean } = {},
): ScopeLevel<K>[] {
  return levels.enabled.filter((l) => {
    if (l.role === "root" && opts.keepRoot) return true;
    return nodes.filter((n) => n.type === l.key && n.status !== "archived").length > 1;
  });
}

// ---------------------------------------------------------------------------------------------
// Paths (ltree)

const LABEL_RE = /^[a-z0-9_]{1,63}$/;

/** True when `label` is a valid ltree label as we mint them (lowercase, digits, `_`). */
export function isScopeLabel(label: string): boolean {
  return LABEL_RE.test(label);
}

/** A path label from a display name: "Downtown Sports Park" → `downtown_sports_park`. */
export function scopeLabelFromName(name: string): string {
  return scopeLabel(name).slice(0, 40).replace(/_+$/, "") || "node";
}

export function pathLabels(path: string): string[] {
  return path ? path.split(".") : [];
}

/** 1 for the root. */
export function pathDepth(path: string): number {
  return pathLabels(path).length;
}

export function parentPath(path: string): string | null {
  const i = path.lastIndexOf(".");
  return i < 0 ? null : path.slice(0, i);
}

/** Every ancestor path, root first, excluding `path` itself. */
export function ancestorPaths(path: string): string[] {
  const labels = pathLabels(path);
  return labels.slice(0, -1).map((_, i) => labels.slice(0, i + 1).join("."));
}

/** Move `path` from under `fromPrefix` to under `toPrefix` (unchanged when not within). */
export function rebasePath(path: string, fromPrefix: string, toPrefix: string): string {
  if (!isWithin(path, fromPrefix)) return path;
  return toPrefix + path.slice(fromPrefix.length);
}

/** A node's ancestors, nearest first (a team's branch, then organization, then academy). */
export function ancestors(nodes: readonly ScopeNode[], nodeId: string): ScopeNode[] {
  const byId = new Map(nodes.map((n) => [n.id as string, n]));
  const out: ScopeNode[] = [];
  const seen = new Set<string>();
  let cur = byId.get(nodeId)?.parentId ?? null;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const n = byId.get(cur);
    if (!n) break;
    out.push(n);
    cur = n.parentId;
  }
  return out;
}

/** Every node strictly under `nodeId` (by path), shallowest first. */
export function descendants(nodes: readonly ScopeNode[], nodeId: string): ScopeNode[] {
  const self = nodes.find((n) => n.id === nodeId);
  if (!self) return [];
  return nodes
    .filter((n) => n.id !== self.id && isWithin(n.path, self.path))
    .sort((a, b) => pathDepth(a.path) - pathDepth(b.path) || a.path.localeCompare(b.path));
}

export function childrenOf(nodes: readonly ScopeNode[], nodeId: string | null): ScopeNode[] {
  return nodes.filter((n) => n.parentId === nodeId);
}

export interface ScopeTreeItem {
  node: ScopeNode;
  depth: number;
  children: ScopeTreeItem[];
}

/** Nested view of a flat node list, children sorted by name. Nodes without a reachable root are dropped. */
export function buildScopeTree(nodes: readonly ScopeNode[]): ScopeTreeItem[] {
  const make = (n: ScopeNode, depth: number, seen: Set<string>): ScopeTreeItem => {
    seen.add(n.id);
    return {
      node: n,
      depth,
      children: childrenOf(nodes, n.id)
        .filter((c) => !seen.has(c.id))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((c) => make(c, depth + 1, seen)),
    };
  };
  const seen = new Set<string>();
  return nodes
    .filter((n) => n.parentId === null)
    .map((n) => make(n, 1, seen));
}

// ---------------------------------------------------------------------------------------------
// Validation

export type ScopeIssueCode =
  | "unknown_type"
  | "level_disabled"
  | "root_missing"
  | "multiple_roots"
  | "root_has_parent"
  | "parent_missing"
  | "parent_not_allowed"
  | "parent_archived"
  | "leaf_has_children"
  | "too_deep"
  | "bad_path"
  | "duplicate_path";

export interface ScopeIssue {
  code: ScopeIssueCode;
  nodeId: Id<"scope"> | null;
  message: string;
}

/**
 * Whether a node of `type` may be placed under `parentId` (create or move). Returns the first
 * problem, or null. `nodeId` (for a move) rejects moving a node under itself or a descendant.
 */
export function checkScopePlacement(
  nodes: readonly ScopeNode[],
  levels: ScopeLevels,
  input: { type: string; parentId: Id<"scope"> | null; nodeId?: Id<"scope"> },
): ScopeIssue | null {
  const nodeId = input.nodeId ?? null;
  const level = levels.all.find((l) => l.key === input.type);
  if (!level) return { code: "unknown_type", nodeId, message: `Unknown level "${input.type}".` };
  if (!level.enabled)
    return {
      code: "level_disabled",
      nodeId,
      message: `${level.label} isn't a level this academy uses.`,
    };
  if (level.role === "root") {
    if (input.parentId !== null)
      return {
        code: "root_has_parent",
        nodeId,
        message: `${level.label} is the top level and has no parent.`,
      };
    const other = nodes.find((n) => n.type === level.key && n.id !== nodeId);
    return other
      ? {
          code: "multiple_roots",
          nodeId,
          message: `There is already a ${level.label.toLowerCase()}.`,
        }
      : null;
  }
  if (input.parentId === null)
    return {
      code: "parent_missing",
      nodeId,
      message: `Choose where this ${level.label.toLowerCase()} sits.`,
    };
  const parent = nodes.find((n) => n.id === input.parentId);
  if (!parent) return { code: "parent_missing", nodeId, message: "That parent no longer exists." };
  if (nodeId && (parent.id === nodeId || ancestors(nodes, parent.id).some((a) => a.id === nodeId)))
    return { code: "parent_not_allowed", nodeId, message: "A node can't move under itself." };
  const parentLevel = levels.all.find((l) => l.key === parent.type);
  if (!level.parentsInUse.includes(parent.type))
    return {
      code: "parent_not_allowed",
      nodeId,
      message: `A ${level.label.toLowerCase()} can't sit under a ${(parentLevel?.label ?? parent.type).toLowerCase()}.`,
    };
  if (parent.status === "archived")
    return { code: "parent_archived", nodeId, message: `${parent.name} is archived.` };
  const subtreeHeight = nodeId
    ? Math.max(0, ...descendants(nodes, nodeId).map((d) => pathDepth(d.path))) -
      pathDepth(nodes.find((n) => n.id === nodeId)?.path ?? "")
    : 0;
  if (pathDepth(parent.path) + 1 + Math.max(0, subtreeHeight) > MAX_SCOPE_DEPTH)
    return {
      code: "too_deep",
      nodeId,
      message: `The tree can be at most ${MAX_SCOPE_DEPTH} levels deep.`,
    };
  return null;
}

/** Every rule the tree breaks under `levels`, or [] when it is consistent. */
export function validateScopeTree(nodes: readonly ScopeNode[], levels: ScopeLevels): ScopeIssue[] {
  const issues: ScopeIssue[] = [];
  const roots = nodes.filter((n) => n.parentId === null);
  if (!roots.length)
    issues.push({ code: "root_missing", nodeId: null, message: "The tree has no root." });
  if (roots.length > 1)
    for (const r of roots.slice(1))
      issues.push({ code: "multiple_roots", nodeId: r.id, message: `${r.name} is a second root.` });
  const byId = new Map(nodes.map((n) => [n.id as string, n]));
  const paths = new Map<string, string>();
  for (const n of nodes) {
    const level = levels.all.find((l) => l.key === n.type);
    if (!level) {
      issues.push({
        code: "unknown_type",
        nodeId: n.id,
        message: `${n.name} has unknown level "${n.type}".`,
      });
      continue;
    }
    if (!level.enabled)
      issues.push({
        code: "level_disabled",
        nodeId: n.id,
        message: `${n.name} is a ${level.label.toLowerCase()}, a level this academy doesn't use.`,
      });
    const dup = paths.get(n.path);
    if (dup)
      issues.push({
        code: "duplicate_path",
        nodeId: n.id,
        message: `${n.name} shares its path with another node.`,
      });
    paths.set(n.path, n.id);
    const labels = pathLabels(n.path);
    if (!labels.length || !labels.every(isScopeLabel))
      issues.push({
        code: "bad_path",
        nodeId: n.id,
        message: `${n.name} has an invalid path "${n.path}".`,
      });
    if (pathDepth(n.path) > MAX_SCOPE_DEPTH)
      issues.push({
        code: "too_deep",
        nodeId: n.id,
        message: `${n.name} is deeper than ${MAX_SCOPE_DEPTH} levels.`,
      });
    if (n.parentId === null) {
      if (level.role !== "root")
        issues.push({
          code: "root_missing",
          nodeId: n.id,
          message: `${n.name} has no parent but isn't the ${levels.root.label.toLowerCase()}.`,
        });
      else if (pathDepth(n.path) !== 1)
        issues.push({
          code: "bad_path",
          nodeId: n.id,
          message: `The root's path must be one label.`,
        });
      continue;
    }
    if (level.role === "root")
      issues.push({
        code: "root_has_parent",
        nodeId: n.id,
        message: `${n.name} is the top level and can't have a parent.`,
      });
    const parent = byId.get(n.parentId);
    if (!parent) {
      issues.push({
        code: "parent_missing",
        nodeId: n.id,
        message: `${n.name}'s parent is missing.`,
      });
      continue;
    }
    if (parent.type === levels.leaf.key)
      issues.push({
        code: "leaf_has_children",
        nodeId: parent.id,
        message: `${parent.name} is a ${levels.leaf.label.toLowerCase()} and can't hold other nodes.`,
      });
    else if (!level.parentsInUse.includes(parent.type))
      issues.push({
        code: "parent_not_allowed",
        nodeId: n.id,
        message: `${n.name} can't sit under ${parent.name}.`,
      });
    if (parentPath(n.path) !== parent.path)
      issues.push({
        code: "bad_path",
        nodeId: n.id,
        message: `${n.name}'s path doesn't continue ${parent.name}'s.`,
      });
  }
  return issues;
}

// ---------------------------------------------------------------------------------------------
// Level-change migration (preview → move nodes → rewrite paths)

export interface ScopeMove {
  nodeId: Id<"scope">;
  name: string;
  type: string;
  fromParentId: Id<"scope"> | null;
  toParentId: Id<"scope"> | null;
  fromPath: string;
  toPath: string;
}

export interface ScopeLevelChangePreview {
  /** Default nodes created for newly enabled levels (children move under them). */
  created: ScopeNode[];
  /** Nodes of switched-off levels; what they own re-homes to their new parent. */
  removed: { node: ScopeNode; ownerAfter: Id<"scope"> }[];
  /** Every surviving node whose parent or path changes. */
  moves: ScopeMove[];
  /** The tree after the change. */
  after: ScopeNode[];
  /** Why the change can't run (empty = it can). */
  blocked: string[];
}

export interface ScopeLevelChangeInput {
  nodes: readonly ScopeNode[];
  set: ScopeTypeSet;
  to: TenantScopeConfig;
  /** Id for a node the migration creates. Defaults to `scp_new_<type>_<n>`. */
  newId?: (type: string, parent: ScopeNode, n: number) => Id<"scope">;
  /** Name for a created node. Defaults to "Main <label>". */
  defaultName?: (level: ScopeLevel, parent: ScopeNode) => string;
}

/**
 * What switching a tenant to `to` would do to its tree: nodes of switched-off levels are
 * removed and their children move up to the nearest surviving ancestor; a newly enabled level
 * gets one default node under each parent whose children belong below it; every path under a
 * moved node is rewritten. Pure — the caller applies `after` in one transaction.
 */
export function previewScopeLevelChange(input: ScopeLevelChangeInput): ScopeLevelChangePreview {
  const { nodes, set } = input;
  const blocked = validateTenantScopeConfig(set, input.to);
  const levels = resolveScopeLevels(set, input.to);
  const rankOf = (type: string) => set.get(type)?.rank ?? Number.MAX_SAFE_INTEGER;
  const enabled = new Set(levels.enabled.map((l) => l.key as string));
  const byId = new Map(nodes.map((n) => [n.id as string, n]));

  // 1. drop switched-off levels; survivors re-parent to the nearest surviving ancestor.
  const removedNodes = nodes.filter((n) => !enabled.has(n.type));
  const survivors = nodes.filter((n) => enabled.has(n.type));
  const parentOf = new Map<string, Id<"scope"> | null>();
  const nearestSurvivor = (id: Id<"scope"> | null): Id<"scope"> | null => {
    let cur = id;
    while (cur) {
      const n = byId.get(cur);
      if (!n) return null;
      if (enabled.has(n.type)) return n.id;
      cur = n.parentId;
    }
    return null;
  };
  for (const n of survivors) parentOf.set(n.id, nearestSurvivor(n.parentId));

  // 2. newly used levels: one default node per parent whose children should sit below it.
  const created: ScopeNode[] = [];
  const all = new Map<string, ScopeNode>(survivors.map((n) => [n.id, n]));
  let seq = 0;
  for (const level of levels.enabled) {
    if (level.role !== "level") continue;
    if (survivors.some((n) => n.type === level.key)) continue;
    for (const parent of [...all.values()].sort((a, b) => rankOf(a.type) - rankOf(b.type))) {
      if (!level.parentsInUse.includes(parent.type)) continue;
      const moving = [...all.values()].filter(
        (c) =>
          parentOf.get(c.id) === parent.id &&
          rankOf(c.type) > level.rank &&
          (levels.all.find((l) => l.key === c.type)?.parentsInUse ?? []).includes(level.key),
      );
      if (!moving.length) continue;
      seq += 1;
      const node: ScopeNode = {
        id: input.newId?.(level.key, parent, seq) ?? (`scp_new_${level.key}_${seq}` as Id<"scope">),
        tenantId: parent.tenantId,
        type: level.key,
        name: input.defaultName?.(level, parent) ?? `Main ${level.label.toLowerCase()}`,
        path: "",
        parentId: parent.id,
        status: "active",
      };
      created.push(node);
      all.set(node.id, node);
      parentOf.set(node.id, parent.id);
      for (const c of moving) parentOf.set(c.id, node.id);
    }
  }

  // 3. rewrite paths top-down; siblings that now share a label get a suffix.
  const after: ScopeNode[] = [];
  const pathOf = new Map<string, string>();
  const place = (id: string, parentPathValue: string | null) => {
    const n = all.get(id)!;
    const siblings = new Set(
      after
        .filter((x) => parentOf.get(x.id) === parentOf.get(id))
        .map((x) => pathLabels(x.path).at(-1)),
    );
    const base = n.path ? pathLabels(n.path).at(-1)! : scopeLabelFromName(n.name);
    let label = base;
    for (let i = 2; siblings.has(label); i++) label = `${base}_${i}`;
    const path = parentPathValue ? `${parentPathValue}.${label}` : label;
    pathOf.set(id, path);
    after.push({ ...n, parentId: parentOf.get(id) ?? null, path });
    const kids = [...all.values()]
      .filter((c) => parentOf.get(c.id) === id)
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const k of kids) place(k.id, path);
  };
  for (const r of [...all.values()].filter((n) => (parentOf.get(n.id) ?? null) === null))
    place(r.id, null);

  const moves: ScopeMove[] = [];
  for (const n of survivors) {
    const next = after.find((x) => x.id === n.id);
    if (!next) continue;
    if (next.path !== n.path || next.parentId !== n.parentId)
      moves.push({
        nodeId: n.id,
        name: n.name,
        type: n.type,
        fromParentId: n.parentId,
        toParentId: next.parentId,
        fromPath: n.path,
        toPath: next.path,
      });
  }
  const rootId = after.find((n) => n.parentId === null)?.id ?? null;
  const removed = removedNodes.flatMap((node) => {
    const ownerAfter = nearestSurvivor(node.parentId) ?? rootId;
    return ownerAfter ? [{ node, ownerAfter }] : [];
  });

  for (const issue of validateScopeTree(after, levels)) blocked.push(issue.message);
  return { created, removed, moves, after, blocked: [...new Set(blocked)] };
}

// ---------------------------------------------------------------------------------------------
// Settings inherited down the tree

/** The commercial settings a node inherits from its nearest ancestor that sets them. */
export interface ScopeCommercialSettings {
  regionId: Id<"region"> | null;
  currency: string;
  locale: string;
  /** Basis points (500 = 5%). */
  taxBps: number;
  timezone: string;
  /** The business entity that issues this scope's invoices. */
  invoicingEntityId: Id<"entity"> | null;
}

export interface InheritedValue<V> {
  value: V;
  /** The node that set it; null when it is the tenant default. */
  from: Id<"scope"> | null;
  inherited: boolean;
}

export type InheritedSettings<T> = { [K in keyof T]: InheritedValue<T[K]> };

/**
 * Each setting's effective value at `nodeId`: the node's own value, else the nearest
 * ancestor's, else `defaults`. `undefined` means "not set here — inherit"; an explicit `null`
 * is a value (e.g. "no invoicing entity").
 */
export function resolveScopeSettings<T extends object>(
  nodes: readonly ScopeNode[],
  nodeId: string,
  own: Readonly<Record<string, Partial<T> | undefined>>,
  defaults: T,
): InheritedSettings<T> {
  const chain = [nodeId, ...ancestors(nodes, nodeId).map((a) => a.id as string)];
  const out = {} as InheritedSettings<T>;
  for (const key of Object.keys(defaults) as (keyof T)[]) {
    let found: InheritedValue<T[keyof T]> | null = null;
    for (const [i, id] of chain.entries()) {
      const v = own[id]?.[key];
      if (v !== undefined) {
        found = { value: v as T[keyof T], from: id as Id<"scope">, inherited: i > 0 };
        break;
      }
    }
    out[key] = found ?? { value: defaults[key], from: null, inherited: true };
  }
  return out;
}
