import type { AdminStructure, StructureBranch } from "@academorix/api";
import { isWithin, type Id, type Region, type ScopeNode } from "@academorix/domain";
import { useCan, useTenancyContext, useTenant } from "@academorix/tenancy";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { useStructure } from "../refine";

/*
 * The scope the scope-level settings apply to — an organization or a branch — picked in
 * the settings sidebar's scope block. Remembered per device; the list comes from the
 * structure read model (so only scopes the session can see).
 */

export interface SettingsScope {
  id: Id<"scope">;
  kind: "organization" | "branch";
  name: string;
  /** ltree path — shown as the scope's slug. */
  path: string;
  organizationId: Id<"scope">;
  organizationName: string;
  /** Nearest first (a branch's organization). */
  ancestors: readonly Id<"scope">[];
  branch: StructureBranch | null;
  /** A branch's region; an organization's first branch's region. */
  region: Region | null;
}

interface ScopeState {
  structure: AdminStructure | undefined;
  /** False only while the structure read model is still loading. */
  ready: boolean;
  scopes: readonly SettingsScope[];
  scope: SettingsScope | null;
  setScope(id: string): void;
}

const Ctx = createContext<ScopeState | null>(null);
// Per academy and per tab (CXF-020): yesterday's branch scope, or another academy's, is never
// silently reused; a new tab opens at the academy scope.
const KEY = "academorix.settings.scope";
const keyFor = (tenantId: string | undefined) => `${KEY}.${tenantId ?? "-"}`;

function read(tenantId: string | undefined): string | null {
  try {
    return window.sessionStorage.getItem(keyFor(tenantId));
  } catch {
    return null;
  }
}

export function scopesOf(s: AdminStructure): SettingsScope[] {
  return s.organizations.flatMap((o) => [
    {
      id: o.organization.scopeId,
      kind: "organization" as const,
      name: o.organization.name,
      path: o.path,
      organizationId: o.organization.scopeId,
      organizationName: o.organization.name,
      ancestors: [],
      branch: null,
      region: o.branches[0]?.region ?? null,
    },
    ...o.branches.map((b) => ({
      id: b.branch.scopeId,
      kind: "branch" as const,
      name: b.branch.name,
      path: b.path,
      organizationId: o.organization.scopeId,
      organizationName: o.organization.name,
      ancestors: [o.organization.scopeId],
      branch: b,
      region: b.region,
    })),
  ]);
}

/**
 * The scopes from the tenancy snapshot (the caller's granted organizations and branches), for
 * someone without `structure.view` — front desk, coaches, medical staff. No region or branch
 * detail: those come from the structure read model only.
 */
export function scopesFromNodes(
  nodes: readonly ScopeNode[],
  grantedPaths: readonly string[],
): SettingsScope[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const orgOf = (n: ScopeNode): ScopeNode | undefined => {
    for (let p = n.parentId ? byId.get(n.parentId) : undefined; p;)
      if (p.type === "organization") return p;
      else p = p.parentId ? byId.get(p.parentId) : undefined;
    return undefined;
  };
  return nodes.flatMap((n): SettingsScope[] => {
    if (n.type !== "organization" && n.type !== "branch") return [];
    if (n.status === "archived" || !grantedPaths.some((g) => isWithin(n.path, g))) return [];
    const org = n.type === "organization" ? n : orgOf(n);
    return [
      {
        id: n.id,
        kind: n.type,
        name: n.name,
        path: n.path,
        organizationId: org?.id ?? n.id,
        organizationName: org?.name ?? n.name,
        ancestors: n.type === "branch" && org ? [org.id] : [],
        branch: null,
        region: null,
      },
    ];
  });
}

export function SettingsScopeProvider({ children }: { children: ReactNode }) {
  // Only ask for the structure read model when the server would answer it (rule 5).
  const canReadStructure = useCan("structure.view", null);
  const { model } = useTenancyContext();
  const q = useStructure(canReadStructure);
  const structure = q.data;
  // Settled: loaded, failed (pages render without it), or not the caller's to read.
  const ready = !!model && (!canReadStructure || structure !== undefined || q.isError);
  const tenantId = useTenant().tenant?.id;
  const [id, setId] = useState<string | null>(() => read(tenantId));
  const scopes = useMemo(
    () =>
      structure
        ? scopesOf(structure)
        : canReadStructure || !model
          ? []
          : scopesFromNodes(model.scopes, model.grantedPaths),
    [structure, canReadStructure, model],
  );
  const scope = scopes.find((s) => s.id === id) ?? scopes[0] ?? null;
  const setScope = useCallback(
    (next: string) => {
      setId(next);
      try {
        window.sessionStorage.setItem(keyFor(tenantId), next);
      } catch {
        /* storage blocked */
      }
    },
    [tenantId],
  );
  const value = useMemo(
    () => ({ structure, ready, scopes, scope, setScope }),
    [structure, ready, scopes, scope, setScope],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSettingsScope(): ScopeState {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSettingsScope must be used inside the settings shell");
  return c;
}
