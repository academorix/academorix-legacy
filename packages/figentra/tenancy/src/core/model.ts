import type { TenancySnapshot } from "@academorix/api";
import {
  isWithin,
  levelLabel,
  resolveScopeLevels,
  visibleScopeLevels,
  type ScopeLevel,
  type ScopeLevels,
  type ScopeNode,
  type ScopeTypeSet,
  type TenantMembership,
} from "@academorix/domain";

/*
 * The platform-agnostic tenancy model: everything the provider, the hooks and both sets of
 * switchers derive from one `TenancySnapshot`. Pure — tested without React.
 */

export interface TenantBranding {
  name: string;
  logoUrl: string | null;
  /** Brand accent (hex). */
  color: string;
}

export interface ScopeOption {
  /** null = "All …" — the caller's whole granted area. */
  id: ScopeNode["id"] | null;
  /**
   * The node's name. On the "All …" entry this is the English fallback; `useActiveScope` hands
   * out the translated one (`localizeScopeOptions`, catalogue key `scope.all`).
   */
  label: string;
  /** Level key, or null for "All". */
  level: string | null;
  /** On the "All …" entry only: the level whose plural it names ("branch" in "All branches"). */
  allOf: string | null;
  /** The level's (tenant-renamed) label, for grouping. */
  levelLabel: string | null;
  path: string | null;
  /** Parent names, nearest last ("Elite Sport"), for disambiguation. */
  context: string | null;
}

export interface TenancyModel {
  tenant: TenancySnapshot["tenant"];
  account: TenancySnapshot["account"];
  memberships: readonly TenantMembership[];
  branding: TenantBranding;
  flags: Readonly<Record<string, boolean>>;
  consoleRole: TenancySnapshot["consoleRole"];
  scopeTypes: ScopeTypeSet;
  levels: ScopeLevels;
  /** The part of the tree the caller can see. */
  scopes: readonly ScopeNode[];
  grantedPaths: readonly string[];
  /** Nodes the caller may filter to: inside a granted path (ancestors are context only). */
  selectable: readonly ScopeNode[];
  /** Levels with more than one node (single-node levels are hidden). */
  visibleLevels: readonly ScopeLevel[];
  /** Scope switcher options, "All …" first. Fewer than two means: don't show a switcher. */
  scopeOptions: readonly ScopeOption[];
  /** More than one academy — show the tenant switcher. */
  canSwitchTenant: boolean;
  /** Grants on more than one scope — show the scope chip (mobile). */
  multiScope: boolean;
}

export function buildTenancyModel(
  snapshot: TenancySnapshot,
  scopeTypes: ScopeTypeSet,
): TenancyModel {
  const levels = resolveScopeLevels(scopeTypes, snapshot.scopeConfig);
  const granted = snapshot.grantedPaths;
  const selectable = snapshot.scopes.filter(
    (n) => n.status !== "archived" && granted.some((g) => isWithin(n.path, g)),
  );
  const visibleLevels = visibleScopeLevels(levels, selectable);
  return {
    tenant: snapshot.tenant,
    account: snapshot.account,
    memberships: snapshot.memberships,
    branding: {
      name: snapshot.tenant.name,
      logoUrl: snapshot.tenant.logoUrl,
      color: snapshot.tenant.brandColor,
    },
    flags: snapshot.flags,
    consoleRole: snapshot.consoleRole,
    scopeTypes,
    levels,
    scopes: snapshot.scopes,
    grantedPaths: granted,
    selectable,
    visibleLevels,
    scopeOptions: scopeOptionsFor(levels, visibleLevels, selectable, snapshot.scopes),
    canSwitchTenant: snapshot.memberships.length > 1,
    multiScope: new Set(granted).size > 1,
  };
}

/**
 * Switcher options: "All <plural>" then the nodes of the visible levels above the leaf
 * ("All branches / Downtown / Riyadh"). When only the leaf level is visible (an academy →
 * team tenant, or a coach with two teams) the teams are the options.
 */
export function scopeOptionsFor(
  levels: ScopeLevels,
  visible: readonly ScopeLevel[],
  selectable: readonly ScopeNode[],
  all: readonly ScopeNode[] = selectable,
): ScopeOption[] {
  const nonLeaf = visible.filter((l) => l.role === "level");
  const shown = nonLeaf.length ? nonLeaf : visible.filter((l) => l.role === "leaf");
  if (!shown.length) return [];
  const byId = new Map(all.map((n) => [n.id as string, n]));
  const deepest = shown[shown.length - 1]!;
  const options: ScopeOption[] = [
    {
      id: null,
      label: `All ${levelLabel(levels, deepest.key, { plural: true }).toLowerCase()}`,
      level: null,
      allOf: deepest.key,
      levelLabel: null,
      path: null,
      context: null,
    },
  ];
  for (const level of shown) {
    const nodes = selectable
      .filter((n) => n.type === level.key)
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const n of nodes) {
      const parent = n.parentId ? byId.get(n.parentId) : undefined;
      options.push({
        id: n.id,
        label: n.name,
        level: level.key,
        allOf: null,
        levelLabel: level.label,
        path: n.path,
        context: parent && parent.type !== levels.root.key ? parent.name : null,
      });
    }
  }
  return options;
}

/**
 * The active scope a stored/requested id resolves to: only a selectable node (inside a
 * grant) is honoured; anything else — a stale id, another tenant's node — means "All".
 */
export function resolveActiveScope(
  model: TenancyModel,
  requestedId: string | null | undefined,
): ScopeNode | null {
  if (!requestedId) return null;
  return model.selectable.find((n) => n.id === requestedId) ?? null;
}

/** True when a row's scope path is inside the active scope (no active scope = everything). */
export function inActiveScope(
  activePath: string | null,
  rowPath: string | null | undefined,
): boolean {
  if (!activePath) return true;
  if (!rowPath) return false;
  return isWithin(rowPath, activePath);
}
